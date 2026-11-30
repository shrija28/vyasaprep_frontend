import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import BrandLogo from '../../components/BrandLogo';
import { AuthContext } from '../../contexts/AuthContext';
import { AIIcon, AlertIcon, BooksIcon, ExamIcon, InstitutionsIcon, LockIcon, QuestionsIcon, SirenIcon } from '../../components/icons';
import { generateStudentId } from '../../utils/studentId';
import { normalizeExamSubjects } from '../../utils/examStore';
import {
  fetchCompletedSubmissionResult,
  flattenStudentExams,
  clearStudentExamAttempt,
  clearSubmissionIdempotencyKey as clearStoredSubmissionIdempotencyKey,
  getExamDurationSeconds,
  getOrCreateSubmissionIdempotencyKey,
  getStudentExamState,
  isInstitutionLinkedStudent,
  restoreStudentExamAttempt,
  saveStudentExamAttempt,
} from '../../utils/studentExamAccess';
import {
  getStudentExamCacheIdentity,
  invalidateStudentExamQuestionCache,
  loadStudentExamQuestions,
} from '../../utils/studentExamQuestionCache';

const resolveTakeAnotherExamRoute = (profile = null) => (
  isInstitutionLinkedStudent(profile) ? '/student/institution/exams' : '/exam'
);

const formatSubmissionTimestamp = (value) => {
  if (!value) return 'Unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString();
};

const createSubmissionStorage = () => ({
  getItem: (key) => {
    try {
      const sessionValue = window.sessionStorage.getItem(key);
      if (sessionValue) return sessionValue;
    } catch {
      // Fall back to local storage and the in-memory key registry.
    }
    return window.localStorage.getItem(key);
  },
  setItem: (key, value) => {
    let saved = false;
    let lastError;
    try {
      window.sessionStorage.setItem(key, value);
      saved = true;
    } catch (error) {
      lastError = error;
    }
    try {
      window.localStorage.setItem(key, value);
      saved = true;
    } catch (error) {
      lastError = error;
    }
    if (!saved) throw lastError;
  },
  removeItem: (key) => {
    let removed = false;
    let lastError;
    try {
      window.sessionStorage.removeItem(key);
      removed = true;
    } catch (error) {
      lastError = error;
    }
    try {
      window.localStorage.removeItem(key);
      removed = true;
    } catch (error) {
      lastError = error;
    }
    if (!removed) throw lastError;
  },
});

const createActiveAttemptStorage = () => ({
  getItem: (key) => {
    try {
      const localValue = window.localStorage.getItem(key);
      if (localValue) return localValue;
    } catch {
      // Fall back to the current tab's session storage.
    }
    return window.sessionStorage.getItem(key);
  },
  setItem: (key, value) => {
    let saved = false;
    let lastError;
    try {
      window.localStorage.setItem(key, value);
      saved = true;
    } catch (error) {
      lastError = error;
    }
    try {
      window.sessionStorage.setItem(key, value);
      saved = true;
    } catch (error) {
      lastError = error;
    }
    if (!saved) throw lastError;
  },
  removeItem: (key) => {
    let removed = false;
    let lastError;
    try {
      window.localStorage.removeItem(key);
      removed = true;
    } catch (error) {
      lastError = error;
    }
    try {
      window.sessionStorage.removeItem(key);
      removed = true;
    } catch (error) {
      lastError = error;
    }
    if (!removed) throw lastError;
  },
});

const Exam = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = React.useContext(AuthContext);
  const storedUser = (() => {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null');
    } catch {
      return null;
    }
  })();
  const isInstitutionStudentRoute = isInstitutionLinkedStudent(user || storedUser);

  const [examSetId, setExamSetId] = useState(searchParams.get('set') || '');
  const [subject, setSubject] = useState(searchParams.get('subject') || 'General');
  const [examName, setExamName] = useState(searchParams.get('name') || 'KCET Exam');
  const [alreadyCompleted, setAlreadyCompleted] = useState(false);
  const [accessVerified, setAccessVerified] = useState(!searchParams.get('set'));
  const [accessBlockReason, setAccessBlockReason] = useState('');
  const [accessBlockTitle, setAccessBlockTitle] = useState('');
  const [verifiedStudentId, setVerifiedStudentId] = useState('');
  const [activeExamId, setActiveExamId] = useState('');

  // Published exams state for test selection
  const [publishedSubjects, setPublishedSubjects] = useState([]);
  const [loadingPublished, setLoadingPublished] = useState(false);
  const [publishedError, setPublishedError] = useState('');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [questions, setQuestions] = useState([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [questionRetryVersion, setQuestionRetryVersion] = useState(0);
  const [submitError, setSubmitError] = useState('');
  const [attemptPersistenceWarning, setAttemptPersistenceWarning] = useState('');
  const forceQuestionRefreshRef = useRef(false);
  const submissionKeyRef = useRef(null);
  const activeAttemptRef = useRef(null);
  const submissionInFlightRef = useRef(false);

  const reportAttemptStorageError = (error) => {
    console.warn('Unable to persist or restore the active exam attempt.', error);
    setAttemptPersistenceWarning('Browser storage is unavailable. Keep this exam open; answers and timer may not be recoverable after a reload.');
  };

  const getSubmissionIdempotencyKey = () => {
    const scope = `${verifiedStudentId}:${examSetId}`;
    if (submissionKeyRef.current?.scope === scope) {
      return submissionKeyRef.current.key;
    }

    const storageKey = `vyasaprep_submission_idempotency:${encodeURIComponent(scope)}`;
    const key = getOrCreateSubmissionIdempotencyKey({
      storage: {
        ...createSubmissionStorage(),
      },
      storageKey,
      createKey: () => (window.crypto?.randomUUID
        ? window.crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`),
      onStorageError: reportAttemptStorageError,
    });

    submissionKeyRef.current = { scope, key, storageKey };
    if (activeAttemptRef.current) {
      activeAttemptRef.current = {
        ...activeAttemptRef.current,
        submissionIdempotencyKey: key,
      };
      saveStudentExamAttempt({
        storage: createActiveAttemptStorage(),
        studentId: verifiedStudentId,
        examId: activeExamId,
        examSetId,
        attempt: activeAttemptRef.current,
        onStorageError: reportAttemptStorageError,
      });
    }
    return key;
  };

  const clearSubmissionIdempotencyKey = (studentId = verifiedStudentId, setId = examSetId) => {
    const scope = `${studentId}:${setId}`;
    const storageKey = submissionKeyRef.current?.scope === scope
      ? submissionKeyRef.current.storageKey
      : `vyasaprep_submission_idempotency:${encodeURIComponent(scope)}`;
    try {
      clearStoredSubmissionIdempotencyKey({
        storage: createSubmissionStorage(),
        storageKey,
      });
    } catch (error) {
      console.warn('Unable to clear the completed submission retry key.', error);
    }
    if (submissionKeyRef.current?.scope === scope) {
      submissionKeyRef.current = null;
    }
  };

  const clearActiveAttempt = (
    studentId = verifiedStudentId,
    examId = activeExamId,
    setId = examSetId,
  ) => {
    clearStudentExamAttempt({
      storage: createActiveAttemptStorage(),
      studentId,
      examId,
      examSetId: setId,
      onStorageError: (error) => console.warn('Unable to clear the abandoned exam attempt.', error),
    });
    activeAttemptRef.current = null;
  };

  const [started, setStarted] = useState(false);
  const [currentQ, setCurrentQ] = useState(0);
  const [answers, setAnswers] = useState({});
  const [skipped, setSkipped] = useState(new Set());
  const [examDurationSec, setExamDurationSec] = useState(80 * 60);
  const [timeLeft, setTimeLeft] = useState(80 * 60);
  const [attemptStartedAt, setAttemptStartedAt] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState(null);
  const [showAiModal, setShowAiModal] = useState(false);
  const [navFilter, setNavFilter] = useState('all'); // 'all' | 'incorrect' | 'correct' | 'skipped'

  // Memoized evaluated reviews for instant review mode on question paper
  const evaluatedReviews = useMemo(() => {
    if (!submitResult) return [];
    const submittedReviews = submitResult.question_reviews;
    if (Array.isArray(submittedReviews) && submittedReviews.length > 0) {
      return [...submittedReviews]
        .sort((left, right) => left.order_index - right.order_index)
        .map((review, index) => {
          const rawStudentAnswer = review.student_answer_raw;
          const hasRawStudentAnswer = (
            rawStudentAnswer !== null &&
            rawStudentAnswer !== undefined &&
            String(rawStudentAnswer).trim() !== ''
          );
          const rawIndex = hasRawStudentAnswer ? Number(rawStudentAnswer) : NaN;
          const letterIndex = typeof rawStudentAnswer === 'string'
            ? 'ABCD'.indexOf(rawStudentAnswer.trim().toUpperCase())
            : -1;
          return {
            ...review,
            question_number: Number.isInteger(review.order_index)
              ? review.order_index + 1
              : index + 1,
            student_option_index: Number.isInteger(rawIndex)
              ? rawIndex
              : letterIndex >= 0
                ? letterIndex
                : null,
            is_unanswered: review.status === 'unanswered',
          };
        });
    }

    const list = submitResult.detailed_reviews || submitResult.ai_analysis?.detailed_reviews;
    if (list && Array.isArray(list) && list.length > 0) return list;
    return [];
  }, [submitResult]);

  // Memoized evaluation summary (scores, counts, topic performance)
  const evalSummary = useMemo(() => {
    if (!submitResult) return null;
    const aiAnalysis = submitResult.ai_analysis;
    const summary = aiAnalysis?.summary || {};
    const totalVal = submitResult.total_marks ?? summary.total_marks ?? summary.total ?? null;
    const scoreVal = submitResult.score ?? submitResult.score_obtained ?? summary.earned ?? summary.score ?? null;
    const pctVal = submitResult.percentage ?? summary.percentage ?? submitResult.score_pct ?? null;
    const correctCount = submitResult.correct_count ?? summary.correct_count ?? null;
    const incorrectCount = submitResult.incorrect_count ?? summary.incorrect_count ?? summary.wrong_count ?? null;
    const unansCount = submitResult.unanswered_count ?? summary.unanswered_count ?? null;
    return {
      score: scoreVal,
      total: totalVal,
      percentage: pctVal,
      correctCount,
      incorrectCount,
      unansCount,
      band: summary.performance_band || (pctVal === null ? 'Unavailable' : pctVal >= 85 ? "Outstanding Mastery" : pctVal >= 65 ? "Strong Competency" : pctVal >= 45 ? "Developing Competency" : "Foundational Review Needed"),
      pacing: summary.pacing_assessment || (
        Number.isFinite(Number(submitResult.time_taken_sec))
          ? `Exam completed in ${Math.floor(submitResult.time_taken_sec / 60)}m ${submitResult.time_taken_sec % 60}s.`
          : 'Time data unavailable.'
      ),
      verdict: summary.overall_verdict || (
        pctVal === null
          ? 'A score summary is unavailable for this submission.'
          : `Student demonstrated ${pctVal >= 50 ? 'competency' : 'review needed'} across ${subject} KCET syllabus concepts with an overall score of ${pctVal}%.`
      ),
      topicMap: aiAnalysis?.topic_breakdown || {},
      subtypeMap: aiAnalysis?.subtype_breakdown || summary.subtype_breakdown || {},
      blueprintPerf: aiAnalysis?.blueprint_performance || summary.blueprint_performance || null,
      blueprintDiag: summary.blueprint_diagnosis || (aiAnalysis?.blueprint_performance?.diagnosis) || '',
      actionPlan: aiAnalysis?.action_plan || []
    };
  }, [submitResult, questions.length, subject]);

  const [autoSubmittedReason, setAutoSubmittedReason] = useState('');

  // Anti-Cheat & Tab Switch Tracking (2-Strike System)
  const [tabViolations, setTabViolations] = useState(0);
  const tabViolationsRef = useRef(0);
  const [tabSwitchAlert, setTabSwitchAlert] = useState(false);
  const tabSwitchAlertRef = useRef(false);
  const blurTimeoutRef = useRef(null);

  // Floating Security Alert Toast (Copy, Paste, DevTools prevention)
  const [securityToast, setSecurityToast] = useState({ show: false, message: '' });
  const securityToastTimerRef = useRef(null);

  const showSecurityToast = (message) => {
    if (securityToastTimerRef.current) clearTimeout(securityToastTimerRef.current);
    setSecurityToast({ show: true, message });
    securityToastTimerRef.current = setTimeout(() => {
      setSecurityToast({ show: false, message: '' });
    }, 3500);
  };

  useEffect(() => {
    tabSwitchAlertRef.current = tabSwitchAlert;
  }, [tabSwitchAlert]);

  const handleResumeFromTabSwitch = () => {
    tabSwitchAlertRef.current = false;
    setTabSwitchAlert(false);
    window.focus();
  };

  const [studentDetails, setStudentDetails] = useState({ name: 'Loading...', id: 'Loading...' });
  const questionCacheStudentId = getStudentExamCacheIdentity(user || storedUser);

  // 1. Fetch student details
  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include' })
      .then(res => res.json())
      .then(data => {
        if (data.authenticated) {
          setStudentDetails({
            name: data.display_name || data.sub || 'Student',
            id: generateStudentId(data),
            institutionName: data.institution_name || data.institution_code || (data.student_subtype === 'institutional' ? (data.join_code || 'Institution Member') : null)
          });
        } else {
          setStudentDetails({ name: 'Guest Student', id: 'GST-001' });
        }
      })
      .catch(() => {
        setStudentDetails({ name: 'Student', id: 'STD-123' });
      });
  }, []);

  // ── Tab Switch & Focus Monitoring (2-Strike System) ──────────────────────
  useEffect(() => {
    if (!started || submitResult) return;

    const triggerTabViolation = () => {
      // Don't trigger if already submitted or warning modal already active
      if (tabSwitchAlertRef.current) return;

      if (tabViolationsRef.current === 0) {
        tabViolationsRef.current = 1;
        setTabViolations(1);
        tabSwitchAlertRef.current = true;
        setTabSwitchAlert(true);
        showSecurityToast('Tab switch detected! You must remain on this exam tab.');
      } else if (tabViolationsRef.current >= 1) {
        tabViolationsRef.current = 2;
        setTabViolations(2);
        tabSwitchAlertRef.current = true;
        setTabSwitchAlert(true);
        const reason = 'Student switched tabs for the second time. In accordance with examination regulations, your test was automatically cancelled and submitted.';
        setAutoSubmittedReason(reason);
        setTimeout(() => {
          handleSubmitExamRef.current?.(reason);
        }, 1200);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        triggerTabViolation();
      }
    };

    const handleBlur = () => {
      if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
      blurTimeoutRef.current = setTimeout(() => {
        if (document.hidden || !document.hasFocus()) {
          triggerTabViolation();
        }
      }, 350);
    };

    const handleFocus = () => {
      if (blurTimeoutRef.current) {
        clearTimeout(blurTimeoutRef.current);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('focus', handleFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('focus', handleFocus);
      if (blurTimeoutRef.current) clearTimeout(blurTimeoutRef.current);
    };
  }, [started, submitResult]);

  // ── Anti-Cheat: Suppress Copy, Cut, Paste, Right Click & Shortcuts ─────────
  useEffect(() => {
    if (!started || submitResult) return;

    const handleCopy = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.clipboardData) {
        e.clipboardData.clearData();
      }
      showSecurityToast('Blocked Copying question text or options is strictly prohibited.');
    };

    const handlePaste = (e) => {
      e.preventDefault();
      e.stopPropagation();
      showSecurityToast('Blocked Pasting is strictly prohibited during the examination.');
    };

    const handleCut = (e) => {
      e.preventDefault();
      e.stopPropagation();
      showSecurityToast('Blocked Cutting content is disabled during the examination.');
    };

    const handleContextMenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      showSecurityToast('Blocked Right-click context menu is disabled during the exam.');
    };

    const handleDragStart = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };

    const handleSelectStart = (e) => {
      const target = e.target;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      e.preventDefault();
    };

    const handleKeyDown = (e) => {
      const isCtrlOrCmd = e.ctrlKey || e.metaKey;
      const key = e.key ? e.key.toLowerCase() : '';

      // Block Ctrl+C (Copy), Ctrl+V (Paste), Ctrl+X (Cut), Ctrl+A (Select All), Ctrl+U (Source), Ctrl+P (Print), Ctrl+S (Save)
      if (isCtrlOrCmd && ['c', 'v', 'x', 'a', 'u', 'p', 's'].includes(key)) {
        e.preventDefault();
        e.stopPropagation();
        const actionLabels = {
          c: 'Copying',
          v: 'Pasting',
          x: 'Cutting',
          a: 'Select All',
          u: 'Viewing source',
          p: 'Printing',
          s: 'Saving page'
        };
        showSecurityToast(`Blocked ${actionLabels[key] || 'Shortcut'} is strictly disabled during the exam.`);
        return;
      }

      // Block DevTools shortcuts: F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C
      if (e.key === 'F12' || (isCtrlOrCmd && e.shiftKey && ['i', 'j', 'c'].includes(key))) {
        e.preventDefault();
        e.stopPropagation();
        showSecurityToast('Blocked Developer Tools inspection is strictly disabled.');
        return;
      }
    };

    document.addEventListener('copy', handleCopy, true);
    document.addEventListener('paste', handlePaste, true);
    document.addEventListener('cut', handleCut, true);
    document.addEventListener('contextmenu', handleContextMenu, true);
    document.addEventListener('dragstart', handleDragStart, true);
    document.addEventListener('selectstart', handleSelectStart, true);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.removeEventListener('copy', handleCopy, true);
      document.removeEventListener('paste', handlePaste, true);
      document.removeEventListener('cut', handleCut, true);
      document.removeEventListener('contextmenu', handleContextMenu, true);
      document.removeEventListener('dragstart', handleDragStart, true);
      document.removeEventListener('selectstart', handleSelectStart, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [started, submitResult]);

  // Verify URL access against the student's backend-assigned attempt before loading questions.
  useEffect(() => {
    const currentSet = searchParams.get('set') || '';
    const currentSubj = searchParams.get('subject') || '';
    const currentName = searchParams.get('name') || '';

    setExamSetId(currentSet);
    if (currentSubj) setSubject(currentSubj);
    if (currentName) setExamName(currentName);
    if (!currentSet) {
      setAlreadyCompleted(false);
      setAccessBlockReason('');
      setAccessBlockTitle('');
      setVerifiedStudentId('');
      setActiveExamId('');
      setAccessVerified(true);
      return undefined;
    }

    let active = true;
    setAccessVerified(false);
    setAccessBlockReason('');
    setAccessBlockTitle('');
    setVerifiedStudentId('');
    setAlreadyCompleted(false);

    const verifyAccess = async () => {
      let currentBlockTitle = '';
      const setBlockTitle = (title) => {
        currentBlockTitle = title;
        setAccessBlockTitle(title);
      };
      try {
        const authResponse = await fetch('/api/auth/me', { credentials: 'include' });
        if (!authResponse.ok) {
          setBlockTitle(authResponse.status === 401 ? 'Sign In Required' : 'Unable to Verify Student Session');
          throw new Error('Your student session could not be verified. Please sign in again.');
        }
        const sessionProfile = await authResponse.json();
        if (!sessionProfile?.authenticated || sessionProfile.role !== 'student') {
          setBlockTitle('Student Access Required');
          throw new Error('A valid student session is required to access this exam.');
        }
        const sessionStudentId = getStudentExamCacheIdentity(sessionProfile);
        if (
          questionCacheStudentId &&
          sessionStudentId &&
          questionCacheStudentId !== sessionStudentId
        ) {
          invalidateStudentExamQuestionCache({ studentId: questionCacheStudentId });
          throw new Error('The active student account changed. Please reload your exam list.');
        }

        const response = await fetch('/api/student/exams', { credentials: 'include' });
        if (!response.ok) {
          setBlockTitle(response.status === 401 ? 'Sign In Required' : 'Unable to Verify Exam Assignment');
          throw new Error('Exam access could not be verified.');
        }
        const exams = flattenStudentExams(await response.json());
        if (!active) return;
        const assignedExam = exams.find((exam) => String(exam.assigned_set_id || '') === currentSet);
        const durationSeconds = getExamDurationSeconds(assignedExam);
        const currentExamId = String(assignedExam?.exam_id || '');
        setExamDurationSec(durationSeconds);
        setTimeLeft(durationSeconds);
        setActiveExamId(currentExamId);
        const state = getStudentExamState(assignedExam);
        const canOpen = state === 'available' || state === 'retake';
        const savedAttempt = restoreStudentExamAttempt({
          storage: createActiveAttemptStorage(),
          studentId: sessionStudentId,
          examId: currentExamId,
          examSetId: currentSet,
          durationSeconds,
          onStorageError: reportAttemptStorageError,
        });
        activeAttemptRef.current = savedAttempt;
        if (state === 'retake' && !savedAttempt) {
          clearSubmissionIdempotencyKey(sessionStudentId, currentSet);
        }

        if (state === 'completed') {
          setAlreadyCompleted(true);
          const recovered = await fetchCompletedSubmissionResult(fetch, currentSet);
          if (!active) return;
          if (recovered) {
            clearActiveAttempt(sessionStudentId, currentExamId, currentSet);
            clearSubmissionIdempotencyKey(sessionStudentId, currentSet);
            if (submissionKeyRef.current?.scope === `${sessionStudentId}:${currentSet}`) {
              submissionKeyRef.current = null;
            }
            const orderedReviews = [...recovered.question_reviews]
              .sort((left, right) => left.order_index - right.order_index);
            setQuestions(orderedReviews.map((review) => ({
              id: review.question_id,
              text: review.question_text,
              options: Array.isArray(review.options) ? review.options : [],
              topic: review.topic || 'General',
              marks: 1,
              type: 'MCQ',
            })));
            setAnswers(Object.fromEntries(orderedReviews
              .filter((review) => review.student_answer_raw !== null && review.student_answer_raw !== undefined)
              .map((review) => [String(review.order_index), review.student_answer_raw])));
            setSkipped(new Set(orderedReviews
              .map((review, index) => review.status === 'unanswered' ? index : null)
              .filter((index) => index !== null)));
            setVerifiedStudentId(sessionStudentId);
            setSubmitResult(recovered);
            setStarted(orderedReviews.length > 0);
            setCurrentQ(0);
            return;
          }
          setAccessBlockReason(
            'This exam has already been submitted, but its historical review is unavailable.'
          );
          setBlockTitle('Exam Already Completed');
          return;
        }

        setAlreadyCompleted(state === 'completed');
        if (!canOpen) {
          const reasons = {
            completed: 'This assigned exam has already been submitted.',
            expired: 'This exam is past its due date.',
            upcoming: 'This exam is not available yet.',
            unavailable: 'This set is not currently assigned or available to your account.',
          };
          const titles = {
            completed: 'Exam Already Completed',
            expired: 'Exam Expired',
            upcoming: 'Exam Not Started',
            unavailable: 'Exam Not Available',
          };
          setBlockTitle(titles[state] || 'Exam Not Available');
          setAccessBlockReason(reasons[state] || 'This exam is not available to your account.');
          return;
        }

        const accessResponse = await fetch('/api/exam/check-access', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ exam_set_id: currentSet }),
        });
        if (!accessResponse.ok) {
          const accessError = await accessResponse.json().catch(() => null);
          const errorCode = String(accessError?.error_code || accessError?.error || '').toLowerCase();
          const errorTitles = {
            exam_not_started: 'Exam Not Started',
            exam_expired: 'Exam Expired',
            subscription_required: 'Subscription Required',
            quota_exhausted: 'Free-Plan Attempt Limit Reached',
            institution_quota_exhausted: 'Institution Attempt Limit Reached',
            already_attempted: 'Retake Not Available',
          };
          setBlockTitle(
            accessResponse.status === 401
              ? 'Sign In Required'
              : errorTitles[errorCode] ||
                (accessResponse.status === 404
                  ? 'Exam Not Available'
                  : accessResponse.status >= 500
                    ? 'Unable to Verify Exam Access'
                    : 'Exam Access Denied')
          );
          throw new Error(
            accessError?.message ||
            'Your subscription or exam eligibility could not be verified.'
          );
        }

        if (active) {
          setVerifiedStudentId(sessionStudentId);
          if (savedAttempt) {
            submissionKeyRef.current = {
              scope: `${sessionStudentId}:${currentSet}`,
              key: savedAttempt.submissionIdempotencyKey,
              storageKey: `vyasaprep_submission_idempotency:${encodeURIComponent(`${sessionStudentId}:${currentSet}`)}`,
            };
          }
        }
      } catch (error) {
        if (active) {
          if (!currentBlockTitle) {
            setBlockTitle('Unable to Verify Exam Access');
          }
          setAccessBlockReason(error.message || 'Exam access could not be verified.');
        }
      } finally {
        if (active) setAccessVerified(true);
      }
    };

    verifyAccess();
    return () => { active = false; };
  }, [searchParams, questionCacheStudentId]);

  // Fetch published exams when no exam is currently chosen
  const fetchPublishedExams = async () => {
    setLoadingPublished(true);
    setPublishedError('');
    try {
      let data = null;

      // Ensure student profile is loaded for affiliation checking
      let student = studentDetails;
      if (!student || !student.id || student.id === 'Loading...') {
        try {
          const meRes = await fetch('/api/auth/me', { credentials: 'include' });
          if (meRes.ok) {
            const meData = await meRes.json();
            if (meData.authenticated) {
              const stdId = generateStudentId(meData);
              student = {
                name: meData.display_name || meData.sub || 'Student',
                id: stdId,
                institutionName: meData.institution_name || meData.institution_code || (meData.student_subtype === 'institutional' ? (meData.join_code || 'Institution Member') : null),
                institution_id: meData.institution_id || meData.join_code,
                student_subtype: meData.student_subtype
              };
              setStudentDetails(student);
              localStorage.setItem('vyasaprep_active_student_id', stdId);
            }
          }
        } catch (e) {}
      } else if (student.id) {
        localStorage.setItem('vyasaprep_active_student_id', student.id);
      }

      // 1. Try primary student exams endpoint
      let res = await fetch('/api/student/exams', { credentials: 'include' });
      if (res.ok) {
        data = await res.json().catch(() => null);
      }

      // 2. Fallback if primary endpoint is not available or returned empty
      let hasExams = data && ((Array.isArray(data.subjects) && data.subjects.length > 0) || (Array.isArray(data.exams) && data.exams.length > 0));

      if (!hasExams) {
        res = await fetch('/api/institution/student/exams', { credentials: 'include' });
        if (res.ok) {
          const instData = await res.json().catch(() => null);
          if (instData && ((Array.isArray(instData.subjects) && instData.subjects.length > 0) || (Array.isArray(instData.exams) && instData.exams.length > 0))) {
            data = instData;
            hasExams = true;
          }
        }
      }

      const fetchedList = [];
      if (data) {
        if (Array.isArray(data.subjects)) {
          data.subjects.forEach(sg => {
            (sg.exams || []).forEach(ex => {
              fetchedList.push({
                ...ex,
                subject: ex.subject || sg.subject,
              });
            });
          });
        } else if (Array.isArray(data.exams)) {
          fetchedList.push(...data.exams);
        } else if (Array.isArray(data.data)) {
          fetchedList.push(...data.data);
        } else if (Array.isArray(data)) {
          fetchedList.push(...data);
        }
      }

      // The backend /api/student/exams endpoint is the authoritative source for exam visibility.
      // Do NOT filter out exams returned by backend.
      const publishedList = fetchedList.filter(ex => ex && ex.is_published !== false);
      const scopedSubjects = normalizeExamSubjects(publishedList);
      setPublishedSubjects(scopedSubjects);

    } catch (err) {
      console.error('Failed to retrieve published exams:', err);
      setPublishedError('Unable to retrieve published exams. Please check your connection.');
      setPublishedSubjects([]);
    } finally {
      setLoadingPublished(false);
    }
  };

  useEffect(() => {
    if (!examSetId) {
      fetchPublishedExams();
    }
    const handleUpdate = () => {
      if (!examSetId) {
        fetchPublishedExams();
      }
    };
    window.addEventListener('exam-created', handleUpdate);
    window.addEventListener('exam-updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('exam-created', handleUpdate);
      window.removeEventListener('exam-updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [examSetId]);

  // Handle selecting an exam from published tests list (Assigned based on Student ID: A, B, C, D...)
  const handleSelectExam = (exam, subjGroup, targetSet) => {
    const assignedSet = exam.sets?.find((set) => set.exam_set_id === exam.assigned_set_id);
    const setObj = targetSet || assignedSet;
    if (!exam.assigned_set_id || !setObj || setObj.exam_set_id !== exam.assigned_set_id) {
      alert('The backend has not assigned an available set to this account.');
      return;
    }
    const setId = setObj.exam_set_id;
    const subj = subjGroup.subject || 'General';
    const name = exam.exam_name || `${subj} Mock Exam`;
    forceQuestionRefreshRef.current = false;
    setSubmitError('');
    setAccessVerified(false);
    setAccessBlockReason('');
    setExamSetId(setId);
    setSubject(subj);
    setExamName(name);
    setSearchParams({
      set: setId,
      subject: subj,
      name: name,
      label: setObj.set_label || 'A'
    });
  };

  // Handle going back to the relevant exam selection page without breaking the student type flow.
  const handleBeginExam = () => {
    setAttemptPersistenceWarning('');
    const startedAt = Date.now();
    const submissionIdempotencyKey = getSubmissionIdempotencyKey();
    const attempt = {
      startedAt,
      durationSeconds: examDurationSec,
      remainingSeconds: examDurationSec,
      answers: {},
      currentQuestion: 0,
      submissionIdempotencyKey,
    };
    activeAttemptRef.current = attempt;
    const persisted = saveStudentExamAttempt({
      storage: createActiveAttemptStorage(),
      studentId: verifiedStudentId,
      examId: activeExamId,
      examSetId,
      attempt,
      onStorageError: reportAttemptStorageError,
    });
    if (!persisted) {
      clearActiveAttempt();
      clearSubmissionIdempotencyKey();
      setAttemptPersistenceWarning('Exam start is blocked because this browser cannot save the retry key and active attempt. Enable browser storage and try again.');
      return;
    }
    setAnswers({});
    setCurrentQ(0);
    setAttemptStartedAt(startedAt);
    setTimeLeft(examDurationSec);
    setStarted(true);
  };

  const handleBackToExamSelection = () => {
    clearActiveAttempt();
    clearSubmissionIdempotencyKey();
    if (submissionKeyRef.current?.scope === `${verifiedStudentId}:${examSetId}`) {
      submissionKeyRef.current = null;
    }
    setAttemptStartedAt(null);
    setAttemptPersistenceWarning('');
    setStarted(false);
    const nextRoute = resolveTakeAnotherExamRoute(user || storedUser);
    if (isInstitutionStudentRoute) {
      setExamSetId('');
      setQuestions([]);
      setStarted(false);
      setAlreadyCompleted(false);
      setAccessBlockReason('');
      setAccessVerified(true);
      setSubmitResult(null);
      setShowAiModal(false);
      setAnswers({});
      setSkipped(new Set());
      setCurrentQ(0);
      setNavFilter('all');
      setLoadError('');
      setSubmitError('');
      setSearchParams({});
      navigate(nextRoute, { replace: true });
      return;
    }
    setExamSetId('');
    setQuestions([]);
    setStarted(false);
    setAlreadyCompleted(false);
    setAccessBlockReason('');
    setAccessVerified(true);
    setSubmitResult(null);
    setShowAiModal(false);
    setAnswers({});
    setSkipped(new Set());
    setCurrentQ(0);
    setNavFilter('all');
    setLoadError('');
    setSubmitError('');
    setSearchParams({});
    fetchPublishedExams();
  };

  // Filtered list of published exams
  const filteredExamsList = React.useMemo(() => {
    const list = [];
    publishedSubjects.forEach(subjGroup => {
      if (selectedSubjectFilter !== 'ALL' && subjGroup.subject.toLowerCase() !== selectedSubjectFilter.toLowerCase()) {
        return;
      }
      (subjGroup.exams || []).forEach(exam => {
        const title = exam.exam_name || `${subjGroup.subject} Mock Exam`;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchTitle = title.toLowerCase().includes(q);
          const matchSubject = subjGroup.subject.toLowerCase().includes(q);
          if (!matchTitle && !matchSubject) return;
        }
        list.push({ exam, subjGroup });
      });
    });
    return list;
  }, [publishedSubjects, selectedSubjectFilter, searchQuery]);

  const handleRetryQuestionLoad = () => {
    forceQuestionRefreshRef.current = true;
    setQuestionRetryVersion((version) => version + 1);
  };

  // Access verification stays authoritative; only validated question content may be reused.
  useEffect(() => {
    if (!examSetId || !accessVerified || accessBlockReason || alreadyCompleted || submitResult) {
      setLoadingQuestions(false);
      return undefined;
    }

    let active = true;
    const shouldForceRefresh = forceQuestionRefreshRef.current;
    forceQuestionRefreshRef.current = false;

    const loadQuestions = async () => {
      setLoadingQuestions(true);
      setLoadError('');
      setQuestions([]);

      try {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(examSetId);
        if (!isUuid) {
          throw new Error('Question content is unavailable from the exam service. This assigned exam cannot be started with substitute questions.');
        }

        const result = await loadStudentExamQuestions({
          studentId: verifiedStudentId,
          examSetId,
          forceRefresh: shouldForceRefresh,
          verifyAccess: () => (
            accessVerified &&
            !accessBlockReason &&
            (!questionCacheStudentId || questionCacheStudentId === verifiedStudentId)
          ),
          fetchQuestions: async () => {
            const response = await fetch(`/api/student/exams/${examSetId}`, { credentials: 'include' });
            if (!response.ok) {
              throw new Error('Question content could not be loaded. Check your connection and retry.');
            }

            const data = await response.json();
            if (!Array.isArray(data.questions) || data.questions.length === 0) {
              throw new Error('Question content is unavailable from the exam service. This assigned exam cannot be started with substitute questions.');
            }

            return {
              subject: data.subject || '',
              questions: data.questions.map((question, index) => ({
                id: `q${index + 1}`,
                text: question.q || question.text || question.question_text,
                options: Array.isArray(question.opts)
                  ? question.opts
                  : Array.isArray(question.options)
                    ? question.options
                    : typeof question.opts === 'string'
                      ? JSON.parse(question.opts)
                      : [],
                topic: question.topic || 'General',
                subtype: question.subtype || 'theory_definition',
                marks: question.marks || 1,
                type: question.type,
                image: question.image,
                images: question.images,
                image_url: question.image_url,
                image_alt: question.image_alt,
                diagram: question.diagram,
                diagrams: question.diagrams,
                diagram_url: question.diagram_url,
                diagram_alt: question.diagram_alt,
                passage: question.passage,
                stimulus: question.stimulus,
                table: question.table,
                table_data: question.table_data,
                directions: question.directions,
                instructions: question.instructions,
                option_images: question.option_images,
                option_metadata: question.option_metadata,
              })),
            };
          },
        });

        if (!active) return;
        setQuestions(result.questions);
        if (result.subject) setSubject(result.subject);
        const savedAttempt = restoreStudentExamAttempt({
          storage: createActiveAttemptStorage(),
          studentId: verifiedStudentId,
          examId: activeExamId,
          examSetId,
          durationSeconds: examDurationSec,
          onStorageError: reportAttemptStorageError,
        });
        if (savedAttempt) {
          activeAttemptRef.current = savedAttempt;
          if (savedAttempt.submissionIdempotencyKey) {
            submissionKeyRef.current = {
              scope: `${verifiedStudentId}:${examSetId}`,
              key: savedAttempt.submissionIdempotencyKey,
              storageKey: `vyasaprep_submission_idempotency:${encodeURIComponent(`${verifiedStudentId}:${examSetId}`)}`,
            };
          }
          setAnswers(savedAttempt.answers);
          setSkipped(new Set(Array.isArray(savedAttempt.skipped) ? savedAttempt.skipped : []));
          setCurrentQ(Math.min(
            Number.isInteger(savedAttempt.currentQuestion) ? savedAttempt.currentQuestion : 0,
            Math.max(0, result.questions.length - 1),
          ));
          setAttemptStartedAt(savedAttempt.startedAt);
          setTimeLeft(savedAttempt.remainingSeconds);
          setStarted(true);
        }
      } catch (error) {
        if (active) {
          setQuestions([]);
          setLoadError(error.message || 'Question content could not be verified. Return to My Exams and try again.');
        }
      } finally {
        if (active) setLoadingQuestions(false);
      }
    };

    loadQuestions();
    return () => { active = false; };
  }, [
    examSetId,
    activeExamId,
    accessVerified,
    accessBlockReason,
    alreadyCompleted,
    submitResult,
    questionCacheStudentId,
    verifiedStudentId,
    examDurationSec,
    questionRetryVersion,
  ]);

  useEffect(() => {
    if (!started || submitResult || !attemptStartedAt || !activeAttemptRef.current) return;
    const record = {
      ...activeAttemptRef.current,
      startedAt: attemptStartedAt,
      durationSeconds: examDurationSec,
      answers,
      skipped: [...skipped],
      currentQuestion: currentQ,
    };
    saveStudentExamAttempt({
      storage: createActiveAttemptStorage(),
      studentId: verifiedStudentId,
      examId: activeExamId,
      examSetId,
      attempt: record,
      onStorageError: reportAttemptStorageError,
    });
    activeAttemptRef.current = record;
  }, [started, submitResult, attemptStartedAt, examDurationSec, answers, skipped, currentQ, verifiedStudentId, activeExamId, examSetId]);

  const handleSubmitExamRef = useRef(null);
  const handleSubmitExam = async (violationReason = '') => {
    if (submitting || submissionInFlightRef.current) return;
    submissionInFlightRef.current = true;
    setSubmitting(true);
    setSubmitError('');

    const effectiveReason = violationReason || autoSubmittedReason || '';
    const idempotencyKey = getSubmissionIdempotencyKey();

    // Format answers map for backend: { "0": "1", "1": "3", ... }
    const formattedAnswers = {};
    Object.keys(answers).forEach(qIdx => {
      formattedAnswers[String(qIdx)] = String(answers[qIdx]);
    });

    const timeTaken = Math.min(examDurationSec, Math.max(0, examDurationSec - timeLeft));

    const recordLocalSubmission = (submissionData) => {
      try {
        const existing = JSON.parse(localStorage.getItem('vyasaprep_submissions') || '[]');
        const activeStudentId = String(
          studentDetails?.kcet_student_id ||
          studentDetails?.id ||
          studentDetails?.sub ||
          studentDetails?.email ||
          localStorage.getItem('vyasaprep_active_student_id') ||
          'STD-001'
        ).trim();

        if (activeStudentId && activeStudentId !== 'STD-001') {
          localStorage.setItem('vyasaprep_active_student_id', activeStudentId);
        }

        const recordedPercentage = submissionData.percentage ??
          submissionData.score_pct ??
          submissionData.ai_analysis?.summary?.percentage ??
          null;
        const hasRecordedPercentage = recordedPercentage !== null &&
          recordedPercentage !== undefined &&
          Number.isFinite(Number(recordedPercentage));
        const newRecord = {
          id: `sub-${Date.now()}`,
          student_id: activeStudentId,
          user_id: activeStudentId,
          student_name: studentDetails?.name || 'Student',
          institution_id: studentDetails?.institution_id || '',
          exam_set_id: examSetId,
          exam_id: examSetId,
          exam_name: examName || `${subject} Practice Exam`,
          subject: subject || 'General',
          set_label: searchParams.get('label') || 'A',
          score: submissionData.score ?? submissionData.ai_analysis?.summary?.earned ?? submissionData.ai_analysis?.summary?.score ?? null,
          total_marks: submissionData.total_marks ?? submissionData.ai_analysis?.summary?.total_marks ?? submissionData.ai_analysis?.summary?.total ?? null,
          correct_count: submissionData.correct_count ?? submissionData.ai_analysis?.summary?.correct_count ?? null,
          incorrect_count: submissionData.incorrect_count ?? submissionData.ai_analysis?.summary?.incorrect_count ?? null,
          unanswered_count: submissionData.unanswered_count ?? submissionData.ai_analysis?.summary?.unanswered_count ?? null,
          percentage: recordedPercentage,
          status: hasRecordedPercentage
            ? Number(recordedPercentage) >= 40 ? 'Pass' : 'Fail'
            : 'Unavailable',
          submitted_at: submissionData.submitted_at ?? submissionData.submission?.submitted_at ?? null,
          time_taken_sec: submissionData.time_taken_sec ?? null
        };
        const updated = [newRecord, ...existing.filter(s => {
          if (!s) return false;
          const sId = String(s.student_id || s.user_id || '').trim();
          const targetId = String(activeStudentId).trim();
          // Keep other students' records unchanged!
          if (sId !== targetId) return true;
          // Replace previous submission of the SAME exam for THIS student
          return !(s.exam_set_id === examSetId || s.exam_name === newRecord.exam_name);
        })];
        localStorage.setItem('vyasaprep_submissions', JSON.stringify(updated));
        const eventDetails = {
          ...newRecord,
          cache_student_id: verifiedStudentId,
        };
        window.dispatchEvent(new CustomEvent('exam-submitted', { detail: eventDetails }));
        window.dispatchEvent(new CustomEvent('exam-completed', { detail: eventDetails }));
        window.dispatchEvent(new CustomEvent('storage', {
          detail: { cache_student_id: verifiedStudentId, exam_set_id: examSetId },
        }));
      } catch (e) {
        console.error('Error recording local submission:', e);
      }
    };

    try {
      const res = await fetch('/api/student/submit', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exam_set_id: examSetId,
          answers: formattedAnswers,
          time_taken_sec: timeTaken,
          idempotency_key: idempotencyKey,
        })
      });

      const data = await res.json();
      if (res.ok) {
        const hasBackendEvaluation = [
          data.score,
          data.correct_count,
          data.percentage,
          data.ai_analysis?.summary?.score,
        ].some((value) => value !== undefined && value !== null);
        if (!hasBackendEvaluation) {
          setSubmitError('The exam was not evaluated by the server. Your answers are preserved; please retry submission.');
          return;
        }

        const finalObj = {
          ...data,
          autoSubmitted: Boolean(effectiveReason),
          violationReason: effectiveReason
        };
        clearSubmissionIdempotencyKey();
        clearActiveAttempt();
        setAttemptStartedAt(null);
        setSubmitResult(finalObj);
        recordLocalSubmission(finalObj);
        if (verifiedStudentId) {
          invalidateStudentExamQuestionCache({
            studentId: verifiedStudentId,
            examSetId,
          });
        }
        setCurrentQ(0);
      } else {
        setSubmitError(data.message || 'The exam could not be submitted. Your answers are preserved; please retry submission.');
      }
    } catch (err) {
      setSubmitError(err.message || 'The exam could not be submitted. Your answers are preserved; please check your connection and retry.');
    } finally {
      submissionInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  useEffect(() => {
    handleSubmitExamRef.current = handleSubmitExam;
  }, [handleSubmitExam]);

  // Exam countdown
  useEffect(() => {
    if (!started || submitResult || !attemptStartedAt) return;

    const deadline = attemptStartedAt + examDurationSec * 1000;
    const updateTimeRemaining = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining === 0) {
        clearInterval(timer);
        handleSubmitExamRef.current?.('Exam time expired.');
      }
    };
    const timer = setInterval(() => {
      updateTimeRemaining();
    }, 1000);
    updateTimeRemaining();

    return () => clearInterval(timer);
  }, [started, submitResult, attemptStartedAt, examDurationSec]);

  const handleAnswer = (optionIdx) => {
    if (submitResult) return; // Read-only evaluation mode
    setAnswers(prev => ({ ...prev, [currentQ]: optionIdx }));
    setSkipped(prev => {
      const next = new Set(prev);
      next.delete(currentQ);
      return next;
    });
  };

  const handleSkip = () => {
    if (submitResult) return;
    setAnswers(prev => {
      if (prev[currentQ] === undefined) return prev;
      const next = { ...prev };
      delete next[currentQ];
      return next;
    });
    setSkipped(prev => {
      const next = new Set(prev);
      next.add(currentQ);
      return next;
    });
    if (currentQ < questions.length - 1) {
      setCurrentQ(prev => prev + 1);
    }
  };

  const handleNext = () => {
    if (!submitResult && answers[currentQ] === undefined) {
      setSkipped(prev => {
        const next = new Set(prev);
        next.add(currentQ);
        return next;
      });
    }
    if (currentQ < questions.length - 1) {
      setCurrentQ(prev => prev + 1);
    }
  };

  const handlePrev = () => {
    if (!submitResult && answers[currentQ] === undefined) {
      setSkipped(prev => {
        const next = new Set(prev);
        next.add(currentQ);
        return next;
      });
    }
    if (currentQ > 0) {
      setCurrentQ(prev => prev - 1);
    }
  };

  const handleSelectQ = (targetIdx) => {
    if (!submitResult && answers[currentQ] === undefined) {
      setSkipped(prev => {
        const next = new Set(prev);
        next.add(currentQ);
        return next;
      });
    }
    setCurrentQ(targetIdx);
  };

  // Quick navigation to jump to next question where student made a mistake
  const handleNextMistake = () => {
    if (!submitResult || !evaluatedReviews || evaluatedReviews.length === 0) return;
    // Search forward
    for (let i = currentQ + 1; i < evaluatedReviews.length; i++) {
      if (
        evaluatedReviews[i].is_correct === false &&
        !evaluatedReviews[i].is_unanswered &&
        evaluatedReviews[i].status !== 'ungradable'
      ) {
        setCurrentQ(i);
        return;
      }
    }
    // Search from start
    for (let i = 0; i <= currentQ; i++) {
      if (
        evaluatedReviews[i].is_correct === false &&
        !evaluatedReviews[i].is_unanswered &&
        evaluatedReviews[i].status !== 'ungradable'
      ) {
        setCurrentQ(i);
        return;
      }
    }
  };

  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <>
      {/* Published Exams Selection Screen (Shown when student visits Exam page without selecting a test yet) */}
      {!examSetId && !submitResult && (
        <div style={{ maxWidth: '1440px', width: '100%', boxSizing: 'border-box', margin: '0 auto', padding: '30px 20px 80px', minHeight: '80vh' }}>
          {/* Header Banner */}
          <div style={{ marginBottom: '28px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
            <div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 12px', borderRadius: '20px', background: 'var(--color-soft-orange)', color: 'var(--color-primary)', fontSize: '0.82rem', fontWeight: 700, marginBottom: '10px' }}>
                <ExamIcon size={16} /> Select Examination
              </div>
              <h1 style={{ fontSize: '2.1rem', fontWeight: 800, color: 'var(--text)', margin: '0 0 8px 0', letterSpacing: '-0.5px' }}>
                Available <span style={{ color: 'var(--color-primary)' }}>Practice Exams</span>
              </h1>
              <p style={{ fontSize: '0.95rem', color: 'var(--muted)', margin: 0 }}>
                Please choose which published test you want to answer to begin your exam
              </p>
            </div>
          </div>

          {/* Filter & Search Bar */}
          <div style={{
            background: 'var(--s1)',
            border: '1px solid var(--border)',
            borderRadius: '14px',
            padding: '16px 20px',
            marginBottom: '24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '16px'
          }}>
            {/* Subject Tabs */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {['ALL', 'Biology', 'Physics', 'Chemistry', 'Mathematics'].map(subj => {
                const isActive = selectedSubjectFilter === subj;
                const count = subj === 'ALL'
                  ? publishedSubjects.reduce((acc, s) => acc + (s.exams?.length || 0), 0)
                  : (publishedSubjects.find(s => s.subject.toLowerCase() === subj.toLowerCase())?.exams?.length || 0);

                return (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => setSelectedSubjectFilter(subj)}
                    style={{
                      padding: '7px 16px',
                      borderRadius: '20px',
                      border: isActive ? '1px solid var(--color-primary)' : '1px solid var(--border)',
                      background: isActive ? 'var(--color-soft-orange)' : 'var(--s2)',
                      color: isActive ? 'var(--color-primary)' : 'var(--muted)',
                      fontWeight: isActive ? 700 : 500,
                      fontSize: '0.85rem',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      transition: 'all 0.2s ease'
                    }}
                  >
                    <span>{subj === 'ALL' ? 'All Subjects' : subj}</span>
                    <span style={{
                      fontSize: '0.72rem',
                      padding: '1px 6px',
                      borderRadius: '10px',
                      background: isActive ? 'rgba(196, 81, 26, 0.15)' : 'rgba(0,0,0,0.04)',
                      color: isActive ? '#fff' : 'var(--muted)'
                    }}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search Input */}
            <div style={{ minWidth: '240px', flex: '1 1 240px', maxWidth: '340px' }}>
              <input
                type="text"
                aria-label="Search exams by name"
                placeholder="Search test by name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="text-input"
                style={{
                  width: '100%',
                  padding: '8px 14px',
                  borderRadius: '10px',
                  fontSize: '0.88rem',
                  background: 'var(--s2)',
                  border: '1px solid var(--border)'
                }}
              />
            </div>
          </div>

          {/* Loading State */}
          {loadingPublished && (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--muted)' }}>
              <div style={{ fontSize: '2rem', marginBottom: '10px' }}>⏳</div>
              <p style={{ fontWeight: 600 }}>Loading available published exams...</p>
            </div>
          )}

          {/* Error State */}
          {publishedError && !loadingPublished && (
            <div style={{ padding: '16px 20px', background: 'rgba(239,68,68,0.1)', border: '1px solid var(--red)', borderRadius: '12px', color: 'var(--red)', marginBottom: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <AlertIcon size={18} style={{ color: 'var(--color-error)' }} />
                {publishedError}
              </span>
              <button type="button" className="btn-outline small" onClick={fetchPublishedExams}>Retry</button>
            </div>
          )}

          {/* Empty State */}
          {!loadingPublished && !publishedError && filteredExamsList.length === 0 && (
            <div style={{
              background: 'var(--s1)',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '60px 20px',
              textAlign: 'center',
              color: 'var(--muted)'
            }}>
              <div style={{ marginBottom: '14px', color: 'var(--color-primary)' }}><ExamIcon size={40} /></div>
              <h3 style={{ fontSize: '1.25rem', color: 'var(--text)', marginBottom: '8px', fontWeight: 700 }}>
                {searchQuery || selectedSubjectFilter !== 'ALL' ? 'No Matching Exams Found' : 'No Published Exams Available'}
              </h3>
              <p style={{ maxWidth: '420px', margin: '0 auto', fontSize: '0.9rem', lineHeight: 1.5 }}>
                {searchQuery || selectedSubjectFilter !== 'ALL'
                  ? 'Try changing your subject filter or search keyword to find available exams.'
                  : 'New mock exams will appear here as soon as they are created and published by your administrator.'}
              </p>
              {(searchQuery || selectedSubjectFilter !== 'ALL') && (
                <button
                  type="button"
                  className="btn-outline small"
                  style={{ marginTop: '16px' }}
                  onClick={() => { setSelectedSubjectFilter('ALL'); setSearchQuery(''); }}
                >
                  Clear Filters
                </button>
              )}
            </div>
          )}

          {/* Published Exams Cards Grid */}
          {!loadingPublished && filteredExamsList.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '20px' }}>
              {filteredExamsList.map(({ exam, subjGroup }) => {
                const defaultSet = exam.sets?.find((set) => set.exam_set_id === exam.assigned_set_id);
                const subjectName = subjGroup.subject || 'General';
                const examState = getStudentExamState(exam);
                const isCompleted = examState === 'completed';

                const badgeColor = subjectName === 'Biology'
                  ? { bg: 'rgba(5,150,105,0.12)', text: '#059669', border: 'rgba(5,150,105,0.3)' }
                  : subjectName === 'Physics'
                    ? { bg: 'rgba(37,99,235,0.12)', text: '#2563eb', border: 'rgba(37,99,235,0.3)' }
                    : subjectName === 'Chemistry'
                      ? { bg: 'rgba(196, 81, 26, 0.12)', text: '#C4511A', border: 'rgba(196, 81, 26, 0.3)' }
                      : { bg: 'rgba(217,119,6,0.12)', text: '#d97706', border: 'rgba(217,119,6,0.3)' };

                return (
                  <div
                    key={exam.exam_id}
                    style={{
                      background: 'var(--s1)',
                      border: isCompleted ? '1px solid rgba(16,185,129,0.35)' : '1px solid var(--border)',
                      borderRadius: '16px',
                      padding: '22px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '16px',
                      transition: 'all 0.25s ease',
                      boxShadow: 'var(--shadow)'
                    }}
                  >
                    <div>
                      {/* Card Header: Subject Tag & Duration */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            background: badgeColor.bg,
                            color: badgeColor.text,
                            border: `1px solid ${badgeColor.border}`
                          }}>
                            {subjectName}
                          </span>
                          {isCompleted && (
                            <span style={{
                              padding: '3px 8px',
                              borderRadius: '4px',
                              background: 'rgba(16, 185, 129, 0.15)',
                              color: '#10b981',
                              border: '1px solid rgba(16, 185, 129, 0.3)',
                              fontSize: '0.75rem',
                              fontWeight: 700
                            }}>
                               Completed (1 Attempt Limit)
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                          Priority Full Length Mock
                        </span>
                      </div>

                      {/* Exam Title */}
                      <h3 style={{ fontSize: '1.18rem', fontWeight: 700, color: 'var(--text)', margin: '0 0 10px 0', lineHeight: 1.4 }}>
                        {exam.exam_name || `${subjectName} Mock Exam`}
                      </h3>

                      {/* Details specs */}
                      <div style={{
                        background: 'var(--s2)',
                        border: '1px solid var(--border)',
                        borderRadius: '10px',
                        padding: '10px 14px',
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: '8px',
                        fontSize: '0.82rem',
                        color: 'var(--muted)',
                        marginBottom: '8px'
                      }}>
                        <div>
                          <span>Questions:</span>{' '}
                          <strong style={{ color: 'var(--text)' }}>60 MCQs</strong>
                        </div>
                        <div>
                          <span>Max Marks:</span>{' '}
                          <strong style={{ color: 'var(--text)' }}>60 Marks</strong>
                        </div>
                        <div>
                          <span>Duration:</span>{' '}
                          <strong style={{ color: 'var(--color-primary)' }}>80 Mins</strong>
                        </div>
                      </div>
                    </div>

                    {/* Action Button */}
                    <div>
                      {isCompleted ? (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled
                          style={{
                            width: '100%',
                            justifyContent: 'center',
                            padding: '10px 16px',
                            fontSize: '0.92rem',
                            fontWeight: 700,
                            cursor: 'not-allowed',
                            background: 'rgba(16, 185, 129, 0.12)',
                            border: '1px solid rgba(16, 185, 129, 0.3)',
                            color: '#10b981'
                          }}
                        >
                          Attempted
                        </button>
                      ) : ['available', 'retake'].includes(examState) ? (
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => handleSelectExam(exam, subjGroup, defaultSet)}
                          style={{
                            width: '100%',
                            justifyContent: 'center',
                            padding: '10px 16px',
                            fontSize: '0.92rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px'
                          }}
                        >
                          {examState === 'retake' ? 'Retake Exam →' : 'Start Exam →'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-primary"
                          disabled
                          style={{ width: '100%', opacity: 0.5, cursor: 'not-allowed' }}
                        >
                          {examState === 'upcoming' ? 'Not Started' : examState === 'expired' ? 'Expired' : 'Unavailable'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      
      {started && !submitResult && <div className="exam-topbar" id="examTopbar">
            <div className="exam-topbar-left">
              <div style={{ background: '#FFFFFF', borderRadius: '6px', padding: '3px 8px' }}>
                <BrandLogo size="sm" />
              </div>
            </div>
            <div className="exam-topbar-center">
              <span className="exam-badge set-badge" id="topbarSet">{examName}</span>
              <span className="exam-badge subject-badge" id="topbarSubject">{subject}</span>
              {studentDetails.institutionName && (
                  <span className="exam-badge" style={{ background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.4)', color: 'var(--color-success-dark)', fontSize: '0.78rem', fontWeight: 600 }}>
                  <InstitutionsIcon size={14} /> {studentDetails.institutionName}
                </span>
              )}
              {submitResult ? (
                <span style={{
                  padding: '4px 12px',
                  borderRadius: '12px',
                  background: 'rgba(16,185,129,0.18)',
                  border: '1px solid rgba(16,185,129,0.5)',
                  color: 'var(--color-success-dark)',
                  fontSize: '0.8rem',
                  fontWeight: 800
                }}>
                   Exam Evaluated
                </span>
              ) : (
                tabViolations === 1 ? (
                  <span style={{
                    padding: '4px 10px',
                    borderRadius: '12px',
                    background: 'rgba(239,68,68,0.22)',
                    border: '1px solid rgba(239,68,68,0.6)',
                    color: 'var(--color-error-dark)',
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}>
                    <AlertIcon size={14} />
                    Tab Warning: 1/2
                  </span>
                ) : null
              )}
            </div>
            <div className="exam-topbar-right">
              {submitResult ? (
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => navigate('/dashboard')}
                  style={{ padding: '6px 14px', fontSize: '0.82rem', fontWeight: 700 }}
                >
                  Dashboard →
                </button>
              ) : (
                <div className="timer-block">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                  <span id="timerDisplay" className="timer-text">{formatTime(timeLeft)}</span>
                </div>
              )}
            </div>
          </div>}

      {examSetId && !accessVerified && !submitResult && (
        <div role="status" style={{ maxWidth: '560px', margin: '60px auto', padding: '32px 24px', textAlign: 'center', color: 'var(--muted)' }}>
          Verifying exam access...
        </div>
      )}

      {/* Backend-authoritative exam access block */}
      {examSetId && accessVerified && accessBlockReason && !submitResult && (
        <div style={{ maxWidth: '700px', margin: '60px auto', padding: '40px 24px', background: 'var(--s1)', border: '1px solid rgba(239, 68, 68, 0.4)', borderRadius: '20px', textAlign: 'center', boxShadow: 'var(--shadow-card)' }}>
          <div style={{ width: '70px', height: '70px', borderRadius: '50%', background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
            <LockIcon size={30} />
          </div>
          <h2 style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--text)', marginBottom: '12px' }}>
            {alreadyCompleted ? 'Exam Already Completed' : accessBlockTitle || 'Exam Not Available'}
          </h2>
          <p style={{ color: 'var(--muted)', fontSize: '0.95rem', lineHeight: 1.6, maxWidth: '520px', margin: '0 auto 28px' }}>
            {accessBlockReason}
          </p>
          <button
            type="button"
            className="btn-primary"
            onClick={handleBackToExamSelection}
            style={{ padding: '12px 28px', fontSize: '1rem', fontWeight: 700, borderRadius: '12px' }}
          >
            ← Return to Available Exams
          </button>
        </div>
      )}

      {submitResult && questions.length === 0 && (
        <section
          aria-label="Saved exam result"
          style={{
            maxWidth: '900px',
            margin: '36px auto',
            padding: '24px',
            background: 'var(--s1)',
            border: '1px solid var(--border)',
            borderRadius: '16px',
            boxShadow: 'var(--shadow-card)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: '0 0 8px', color: 'var(--text)' }}>{examName} — Saved Result</h2>
              <p style={{ margin: 0, color: 'var(--muted)' }}>
                Score: {submitResult.score ?? submitResult.ai_analysis?.summary?.earned ?? submitResult.ai_analysis?.summary?.score ?? '—'}
                {' / '}
                {submitResult.total_marks ?? submitResult.ai_analysis?.summary?.total_marks ?? submitResult.ai_analysis?.summary?.total ?? '—'}
                {' ('}
                {submitResult.percentage ?? submitResult.ai_analysis?.summary?.percentage ?? submitResult.submission?.score_pct ?? '—'}%
                {')'}
              </p>
            </div>
            <button type="button" className="btn-outline" onClick={() => navigate('/dashboard')}>
              Dashboard
            </button>
          </div>
          <div role="status" style={{ marginTop: '18px', padding: '14px', background: 'var(--color-soft-orange)', borderRadius: '10px', color: 'var(--text)' }}>
            Your submission is confirmed, but question-level review data is unavailable for this attempt.
          </div>
        </section>
      )}

      {/* Entry Modal / Pre-Exam Screen */}
      {examSetId && accessVerified && !accessBlockReason && !started && !submitResult && !alreadyCompleted && (
        <div className="overlay" style={{ display: "flex" }}>
          <div className="entry-modal" style={{ maxWidth: '520px', width: '90%' }}>
            <div className="entry-modal-top">
              <button
                type="button"
                onClick={handleBackToExamSelection}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--color-primary)',
                  cursor: 'pointer',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  marginBottom: '10px',
                  alignSelf: 'flex-start'
                }}
              >
                ← Back to Published Tests
              </button>
              <div className="entry-icon" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: '50px' }}>
                <AlertIcon size={32} style={{ color: 'var(--color-primary)' }} />
              </div>
              <h2>{examName}</h2>
              <p>{subject} Examination</p>
            </div>

            <div className="entry-form">
              {loadError ? (
                <div style={{ padding: '20px', background: 'rgba(239,68,68,0.08)', border: '1px solid var(--red)', borderRadius: '12px', color: 'var(--red)', marginBottom: '16px', textAlign: 'center' }}>
                  <p style={{ fontWeight: 600, fontSize: '0.95rem', margin: '0 0 12px 0' }}>{loadError}</p>
                  <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn-primary small"
                      style={{ padding: '8px 16px', fontSize: '0.85rem' }}
                      onClick={handleRetryQuestionLoad}
                      disabled={loadingQuestions}
                    >
                      {loadingQuestions ? 'Retrying…' : 'Retry Loading Questions'}
                    </button>
                    <button type="button" className="btn-outline small" style={{ padding: '8px 16px', fontSize: '0.85rem' }} onClick={handleBackToExamSelection}>
                      Return to My Exams
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="candidate-profile-box" style={{ background: "var(--s2)", border: "1px solid var(--border)", borderRadius: "var(--r)", padding: "14px 16px", marginBottom: "14px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 0", fontSize: "0.88rem" }}>
                      <span style={{ color: "var(--muted)" }}>Candidate Name:</span>
                      <span style={{ fontWeight: "700", color: "var(--text)" }}>{studentDetails.name}</span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 0", fontSize: "0.88rem" }}>
                      <span style={{ color: "var(--muted)" }}>Candidate ID:</span>
                      <span style={{ fontWeight: "700", color: "var(--color-primary)", fontFamily: "monospace" }}>{studentDetails.id}</span>
                    </div>
                  </div>

                  <div className="exam-info-box" style={{ marginBottom: '16px' }}>
                    <div className="info-row"><span><BooksIcon size={16} /> Subject:</span><span>{subject}</span></div>
                    <div className="info-row"><span><QuestionsIcon size={16} /> Questions:</span><span>{loadingQuestions ? 'Loading...' : `${questions.length} Live Questions`}</span></div>
                    <div className="info-row"><span>Time Limit:</span><span>{Math.ceil(examDurationSec / 60)} minutes</span></div>
                  </div>

                  {attemptPersistenceWarning && (
                    <div role="alert" style={{ padding: '12px 14px', marginBottom: '14px', borderRadius: '10px', background: 'var(--color-error-light)', color: 'var(--color-error-dark)' }}>
                      {attemptPersistenceWarning}
                    </div>
                  )}

                  <button 
                    className="btn-generate" 
                    onClick={handleBeginExam}
                    disabled={loadingQuestions || questions.length === 0}
                    style={{ 
                      width: '100%', 
                      justifyContent: 'center',
                      opacity: (loadingQuestions || questions.length === 0) ? 0.45 : 1,
                      cursor: (loadingQuestions || questions.length === 0) ? 'not-allowed' : 'pointer',
                      background: 'var(--color-primary)',
                      border: 'none',
                      color: '#ffffff'
                    }}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                    {loadingQuestions 
                      ? 'Loading Questions...' 
                      : 'Begin Exam →'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Security Alert Toast */}
      {securityToast.show && (
        <div
          className="security-toast-container"
          style={{
            position: 'fixed',
            top: '24px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999999,
            background: '#18181b',
            border: '1.5px solid #ef4444',
            color: '#fca5a5',
            padding: '12px 22px',
            borderRadius: '12px',
            boxShadow: '0 8px 30px rgba(239,68,68,0.45)',
            fontSize: '0.9rem',
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: '10px'
          }}
        >
          <LockIcon size={20} />
          <span>{securityToast.message}</span>
        </div>
      )}

      {/* Mid-Exam Tab Switch Violation Modal (2-Strike System) */}
      {started && tabSwitchAlert && !submitResult && (
        <div className="overlay" style={{ display: 'flex', zIndex: 999998, background: 'rgba(0,0,0,0.95)' }}>
          <div className="entry-modal" style={{
            maxWidth: '520px',
            width: '92%',
            textAlign: 'center',
            border: tabViolations >= 2 ? '2.5px solid var(--red)' : '2px solid #eab308',
            boxShadow: tabViolations >= 2 ? '0 0 35px rgba(239,68,68,0.5)' : '0 0 30px rgba(234,179,8,0.4)',
            borderRadius: '16px',
            padding: '30px 24px'
          }}>
            <div style={{ marginBottom: '14px' }}>
              <span style={{
                fontSize: '0.82rem',
                fontWeight: 800,
                letterSpacing: '0.5px',
                padding: '4px 14px',
                borderRadius: '20px',
                background: tabViolations >= 2 ? 'rgba(239,68,68,0.22)' : 'rgba(234,179,8,0.2)',
                border: tabViolations >= 2 ? '1px solid rgba(239,68,68,0.6)' : '1px solid rgba(234,179,8,0.6)',
                color: tabViolations >= 2 ? '#f87171' : '#facc15',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px'
              }}>
                {tabViolations >= 2 ? (
                  <>
                    <SirenIcon size={20} style={{ color: '#f87171' }} />
                    TAB VIOLATION: DISQUALIFIED (2 OF 2)
                  </>
                ) : (
                  <>
                    <AlertIcon size={20} style={{ color: '#facc15' }} />
                    TAB SWITCH DETECTED (STRIKE 1 OF 2)
                  </>
                )}
              </span>
            </div>

            <div style={{ fontSize: '3.4rem', marginBottom: '10px' }}>
              {tabViolations >= 2 ? 'Blocked' : 'Document'}
            </div>

            <h2 style={{
              color: tabViolations >= 2 ? 'var(--red)' : '#facc15',
              marginBottom: '12px',
              fontSize: '1.45rem',
              fontWeight: 800
            }}>
              {tabViolations >= 2 ? 'Test Automatically Cancelled & Submitted!' : 'Tab Switch Detected!'}
            </h2>

            {tabViolations < 2 ? (
              <div style={{
                background: 'rgba(234,179,8,0.14)',
                border: '1.5px solid rgba(234,179,8,0.5)',
                borderRadius: '10px',
                padding: '14px 16px',
                marginBottom: '16px',
                color: '#fef08a',
                fontSize: '0.92rem',
                lineHeight: '1.5',
                textAlign: 'center',
                fontWeight: 700
              }}>
                Warning  <strong>FINAL WARNING:</strong> You switched away from the exam tab. Tab switching, window unfocusing, and copying questions are strictly prohibited during the exam. If you switch tabs again, your test will be <strong>automatically submitted immediately</strong>!
              </div>
            ) : (
              <div style={{
                background: 'rgba(239,68,68,0.2)',
                border: '2px solid rgba(239,68,68,0.6)',
                borderRadius: '10px',
                padding: '16px',
                marginBottom: '16px',
                color: '#fca5a5',
                fontSize: '0.95rem',
                lineHeight: '1.5',
                textAlign: 'center',
                fontWeight: 700
              }}>
                Blocked Multiple tab switches were detected. Under examination anti-cheat regulations, your exam has been terminated and auto-submitted.
              </div>
            )}

            <p style={{ color: 'var(--text)', marginBottom: '18px', fontSize: '0.88rem', lineHeight: '1.6' }}>
              {tabViolations < 2
                ? 'You must keep this examination window active and focused at all times. Please click below to return to your exam.'
                : 'Evaluating your answers and compiling your performance summary...'}
            </p>

            {tabViolations < 2 ? (
              <button
                type="button"
                className="btn-primary"
                onClick={handleResumeFromTabSwitch}
                style={{
                  width: '100%',
                  justifyContent: 'center',
                  padding: '12px',
                  fontSize: '0.96rem',
                  fontWeight: 800,
                  background: 'linear-gradient(135deg, #C4511A, #8F340A)',
                  cursor: 'pointer'
                }}
              >
                 I Understand — Resume Exam
              </button>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', color: 'var(--red-l)', fontSize: '0.9rem', fontWeight: 700 }}>
                <span className="spinner" style={{ width: '16px', height: '16px', border: '2px solid rgba(239,68,68,0.3)', borderTopColor: '#ef4444', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.8s linear infinite' }}></span>
                Submitting Exam Responses...
              </div>
            )}
          </div>
        </div>
      )}

      {/* Interactive Exam Layout (Handles both Live Test & Evaluated Review Mode) */}
      {started && questions.length > 0 && (
        <div className={`exam-layout ${submitResult ? 'evaluation-mode' : ''} ${started && !submitResult ? 'secure-anti-cheat' : ''}`}>
          <aside className="exam-sidebar">
            {submitResult && (
              <div style={{
                marginBottom: "15px",
                borderRadius: "10px",
                padding: "16px 14px",
                background: "var(--color-soft-orange)",
                border: "1px solid var(--color-light-orange)",
                textAlign: "center"
              }}>
                <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--muted, #9ca3af)", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  Marks Awarded
                </div>
                <div style={{ fontSize: "1.8rem", fontWeight: 900, color: (evalSummary?.percentage ?? 0) >= 50 ? "#28724A" : "#8A5A00", margin: "4px 0" }}>
                  {evalSummary?.score ?? '—'} <span style={{ fontSize: "0.95rem", color: "var(--muted, #9ca3af)", fontWeight: 500 }}>/ {evalSummary?.total ?? '—'}</span>
                </div>
                <div style={{ fontSize: "0.82rem", color: "#15151D", fontWeight: 700 }}>
                  {evalSummary?.percentage ?? '—'}% Marks ({evalSummary?.correctCount ?? '—'} Correct)
                </div>
              </div>
            )}

            <div className="sidebar-section-title">
              {submitResult ? 'Evaluation Navigator' : 'Question Navigator'}
            </div>

            {submitResult && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '4px', marginBottom: '10px' }}>
                {[
                  { id: 'all', label: `All (${questions.length})` },
                  { id: 'incorrect', label: `Wrong (${evalSummary?.incorrectCount ?? '—'})` },
                  { id: 'correct', label: ` Right (${evalSummary?.correctCount ?? '—'})` },
                  { id: 'skipped', label: `Skip (${evalSummary?.unansCount ?? '—'})` }
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNavFilter(tab.id)}
                    style={{
                      padding: '5px 4px',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      borderRadius: '6px',
                      border: 'none',
                      background: navFilter === tab.id ? 'var(--color-primary)' : 'var(--s2)',
                      color: navFilter === tab.id ? '#fff' : 'var(--muted, #9ca3af)',
                      cursor: 'pointer',
                      textAlign: 'center'
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}

            <div className="q-grid">
              {questions.map((q, i) => {
                const rev = evaluatedReviews[i];
                const isAnswered = answers[i] !== undefined;
                const isSkipped = submitResult 
                  ? Boolean(rev?.is_unanswered) 
                  : (!isAnswered && (skipped instanceof Set ? skipped.has(i) : Boolean(skipped?.[i])));
                const isCorrect = submitResult ? Boolean(rev?.is_correct) : false;
                const isIncorrect = submitResult
                  ? Boolean(rev && !isCorrect && !isSkipped && rev.status !== 'ungradable')
                  : false;
                const isCurrent = i === currentQ;

                if (submitResult) {
                  if (navFilter === 'incorrect' && !isIncorrect) return null;
                  if (navFilter === 'correct' && !isCorrect) return null;
                  if (navFilter === 'skipped' && !isSkipped) return null;
                }

                let btnClass = 'q-grid-btn';
                if (submitResult) {
                  if (isCorrect) btnClass += ' correct';
                  else if (isIncorrect) btnClass += ' incorrect';
                  else if (isSkipped) btnClass += ' skipped';
                } else {
                  if (isAnswered) btnClass += ' answered';
                  else if (isSkipped) btnClass += ' skipped';
                }
                if (isCurrent) btnClass += ' current';

                return (
                  <button
                    key={q.id || i}
                    onClick={() => handleSelectQ(i)}
                    className={btnClass}
                    style={{
                      ...(submitResult ? (
                        isCorrect ? { background: '#d1fae5', borderColor: '#10b981', color: '#065f46', fontWeight: 800 } :
                        isIncorrect ? { background: '#fee2e2', borderColor: '#ef4444', color: '#991b1b', fontWeight: 800 } :
                        { background: '#fef08a', borderColor: '#eab308', color: '#854d0e', fontWeight: 800 }
                      ) : (
                        isAnswered ? { background: '#d1fae5', borderColor: '#10b981', color: '#065f46', fontWeight: 800 } :
                        isSkipped ? { background: '#fef08a', borderColor: '#eab308', color: '#854d0e', fontWeight: 800 } : {}
                      )),
                      ...(isCurrent ? { 
                        boxShadow: '0 0 0 3px #EFCDBD',
                        ...((!submitResult && !isAnswered && !isSkipped) ? { background: '#F9ECE5', borderColor: '#EFCDBD', color: '#C4511A', fontWeight: 800 } : {})
                      } : {})
                    }}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </div>

            <div className="q-legend">
              {submitResult ? (
                <>
                  <div className="legend-row">
                    <span className="legend-box correct" style={{ background: '#10b981', border: '1.5px solid #059669' }}></span>
                    Correct (+1 Mark)
                  </div>
                  <div className="legend-row">
                    <span className="legend-box incorrect" style={{ background: '#ef4444', border: '1.5px solid #dc2626' }}></span>
                    Incorrect (0 Marks)
                  </div>
                  <div className="legend-row">
                    <span className="legend-box skipped" style={{ background: '#eab308', border: '1.5px solid #ca8a04' }}></span>
                    Skipped (0 Marks)
                  </div>
                </>
              ) : (
                <>
                  <div className="legend-row">
                    <span className="legend-box answered" style={{ background: '#10b981', border: '1.5px solid #059669' }}></span>
                    Answered
                  </div>
                  <div className="legend-row">
                    <span className="legend-box skipped" style={{ background: '#eab308', border: '1.5px solid #ca8a04' }}></span>
                    Skipped
                  </div>
                  <div className="legend-row">
                    <span className="legend-box current" style={{ background: '#EFCDBD', border: '1.5px solid #C4511A' }}></span>
                    Current
                  </div>
                </>
              )}
            </div>

            {!submitResult ? (
              <>
                <div className="sidebar-progress">
                  <div className="sidebar-prog-label">
                    <span>{Object.keys(answers).length}</span> / <span>{questions.length}</span> answered
                  </div>
                  <div className="sidebar-prog-bar">
                    <div className="sidebar-prog-fill" style={{ width: `${(Object.keys(answers).length / Math.max(1, questions.length)) * 100}%` }}></div>
                  </div>
                </div>

                <button className="btn-submit-exam" onClick={() => handleSubmitExam()} disabled={submitting}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/></svg>
                  {submitting ? 'Submitting...' : 'Submit Paper'}
                </button>
              </>
            ) : null}
          </aside>

          <div className="exam-content">
            {submitError && !submitResult && (
              <div role="alert" style={{ padding: '14px 16px', marginBottom: '16px', borderRadius: '10px', background: 'var(--color-error-light)', border: '1px solid rgba(220,38,38,0.28)', color: 'var(--color-error-dark)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                <span>{submitError}</span>
                <button type="button" className="btn-outline small" onClick={() => handleSubmitExam()} disabled={submitting}>
                  {submitting ? 'Retrying…' : 'Retry Submission'}
                </button>
              </div>
            )}

            {attemptPersistenceWarning && started && !submitResult && (
              <div role="alert" style={{ padding: '12px 14px', marginBottom: '16px', borderRadius: '10px', background: 'var(--color-soft-orange)', border: '1px solid var(--color-light-orange)', color: 'var(--text)' }}>
                {attemptPersistenceWarning}
              </div>
            )}

            {submitResult && evaluatedReviews.length === 0 && (
              <div role="status" style={{ padding: '14px 16px', marginBottom: '16px', borderRadius: '10px', background: 'var(--color-soft-orange)', border: '1px solid var(--color-light-orange)', color: 'var(--text)' }}>
                The saved score is available, but question-level review data was not returned for this submission.
              </div>
            )}

            {submitResult && (
              <div style={{
                background: 'var(--color-soft-orange)',
                border: '1px solid var(--color-light-orange)',
                borderRadius: '14px',
                padding: '16px 20px',
                marginBottom: '18px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '14px'
              }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <AIIcon size={22} />
                    <span style={{ fontSize: '1.15rem', fontWeight: 800, color: '#15151D' }}>
                      {evalSummary ? 'KCET Examination Evaluated' : 'Exam Submitted'}
                    </span>
                    {evalSummary && <span style={{
                      fontSize: '0.78rem',
                      fontWeight: 800,
                      padding: '3px 12px',
                      borderRadius: '14px',
                      background: (evalSummary?.percentage ?? 0) >= 50 ? 'rgba(16,185,129,0.2)' : 'rgba(239,68,68,0.2)',
                      color: (evalSummary?.percentage ?? 0) >= 50 ? '#28724A' : '#A33B32',
                      border: `1px solid ${(evalSummary?.percentage ?? 0) >= 50 ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.4)'}`
                    }}>
                      Total Marks: {evalSummary?.score ?? '—'} / {evalSummary?.total ?? '—'} ({evalSummary?.percentage ?? '—'}%)
                    </span>}
                  </div>
                  {evalSummary ? <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '0.86rem', marginTop: '6px' }}>
                    <span style={{ color: '#28724A', fontWeight: 700 }}>
                       {evalSummary.correctCount ?? '—'} Correct
                    </span>
                    <span style={{ color: '#A33B32', fontWeight: 700 }}>
                      {evalSummary.incorrectCount ?? '—'} Incorrect
                    </span>
                    <span style={{ color: '#8A5A00', fontWeight: 700 }}>
                      {evalSummary.unansCount ?? '—'} Skipped
                    </span>
                  </div> : <p style={{ margin: '6px 0 0', color: 'var(--muted)' }}>Your attempt was submitted. The result is not available yet.</p>}
                  {evalSummary && <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', fontSize: '0.82rem', marginTop: '6px', color: 'var(--muted)' }}>
                    <span>Total questions: {submitResult.total_questions ?? '—'}</span>
                    <span>
                      Time taken: {submitResult.time_taken_sec !== null &&
                      submitResult.time_taken_sec !== undefined &&
                      String(submitResult.time_taken_sec).trim() !== '' &&
                      Number.isFinite(Number(submitResult.time_taken_sec))
                        ? formatTime(Number(submitResult.time_taken_sec))
                        : 'Unavailable'}
                    </span>
                    <span>
                      Submitted: {formatSubmissionTimestamp(
                        submitResult.submitted_at ?? submitResult.submission?.submitted_at
                      )}
                    </span>
                  </div>}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn-outline"
                    onClick={handleBackToExamSelection}
                    style={{ padding: '8px 14px', fontSize: '0.85rem' }}
                  >
                    Take Another Exam
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => navigate('/dashboard')}
                    style={{ padding: '8px 14px', fontSize: '0.85rem' }}
                  >
                    Dashboard
                  </button>
                </div>
              </div>
            )}

            {!submitResult && (
              <div className="exam-top-bar">
                <div className="exam-top-prog">
                  <div className="exam-top-prog-fill" style={{ width: `${((currentQ + 1) / questions.length) * 100}%` }}></div>
                </div>
              </div>
            )}

            {questions[currentQ] && (!submitResult || evaluatedReviews.length > 0) && (() => {
              const currRev = submitResult ? evaluatedReviews[currentQ] : null;
              const isRevCorrect = currRev ? currRev.is_correct : false;
              const isRevSkipped = currRev ? currRev.is_unanswered : false;
              const isRevUngradable = currRev?.status === 'ungradable';

              return (
                <div className={`question-panel ${started && !submitResult ? 'secure-anti-cheat' : ''}`}>
                  <div className="q-meta-row" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
                    <span className="q-num-badge">Question {currentQ + 1} of {questions.length}</span>
                    <span className="q-type-chip">MCQ</span>
                    <span className="q-topic-chip">{currRev?.topic || questions[currentQ].topic || 'General'}</span>
                    <span className="q-marks-chip">{questions[currentQ].marks || 1} mark</span>

                    {submitResult && (
                      <div style={{ marginLeft: 'auto' }}>
                        {isRevCorrect ? (
                          <span style={{
                            background: '#d1fae5',
                            border: '1.5px solid #10b981',
                            color: '#065f46',
                            fontWeight: 800,
                            padding: '4px 12px',
                            borderRadius: '16px',
                            fontSize: '0.82rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}>
                             Correct (+1 Mark)
                          </span>
                        ) : isRevUngradable ? (
                          <span style={{
                            background: '#f1f5f9',
                            border: '1.5px solid #94a3b8',
                            color: '#52525B',
                            fontWeight: 800,
                            padding: '4px 12px',
                            borderRadius: '16px',
                            fontSize: '0.82rem',
                          }}>
                            Result unavailable
                          </span>
                        ) : !isRevSkipped ? (
                          <span style={{
                            background: '#fee2e2',
                            border: '1.5px solid #ef4444',
                            color: '#991b1b',
                            fontWeight: 800,
                            padding: '4px 12px',
                            borderRadius: '16px',
                            fontSize: '0.82rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}>
                            Incorrect (0 Marks)
                          </span>
                        ) : (
                          <span style={{
                            background: '#fef08a',
                            border: '1.5px solid #eab308',
                            color: '#854d0e',
                            fontWeight: 800,
                            padding: '4px 12px',
                            borderRadius: '16px',
                            fontSize: '0.82rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}>
                            Skipped (0 Marks)
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="q-body" style={{ fontSize: '1.15rem', fontWeight: 500, color: 'var(--text)', marginBottom: '24px', lineHeight: '1.6' }}>
                    {questions[currentQ].text}
                  </div>

                  {/* Options Area */}
                  <div className="q-answer-area">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {questions[currentQ].options.map((opt, idx) => {
                        if (submitResult) {
                          const hasCorrectOption = Number.isInteger(currRev?.correct_option_index);
                          const isCorrectChoice = hasCorrectOption && idx === currRev.correct_option_index;
                          const isStudentChoice = (currRev?.student_option_index !== undefined && currRev?.student_option_index !== null)
                            ? (idx === currRev.student_option_index)
                            : (answers[currentQ] === idx);

                          let optBorder = 'var(--color-border)';
                          let optBg = 'var(--s2)';
                          let optTextColor = 'var(--text)';
                          let tag = null;

                          if (isCorrectChoice) {
                            optBorder = '#10b981';
                            optBg = 'rgba(16,185,129,0.12)';
                            optTextColor = '#28724A';
                            tag = (
                              <span style={{
                                fontSize: '0.76rem',
                                fontWeight: 800,
                                color: '#28724A',
                                background: 'rgba(16,185,129,0.22)',
                                border: '1px solid rgba(16,185,129,0.4)',
                                padding: '4px 10px',
                                borderRadius: '6px',
                                marginLeft: 'auto'
                              }}>
                                {isStudentChoice ? " Your Answer (Correct +1 Mark)" : " Correct Answer"}
                              </span>
                            );
                          } else if (isStudentChoice && hasCorrectOption) {
                            optBorder = '#ef4444';
                            optBg = 'rgba(239,68,68,0.12)';
                            optTextColor = '#A33B32';
                            tag = (
                              <span style={{
                                fontSize: '0.76rem',
                                fontWeight: 800,
                                color: '#A33B32',
                                background: 'rgba(239,68,68,0.22)',
                                border: '1px solid rgba(239,68,68,0.4)',
                                padding: '4px 10px',
                                borderRadius: '6px',
                                marginLeft: 'auto'
                              }}>
                                Your Answer (Incorrect)
                              </span>
                            );
                          }

                          return (
                            <div
                              key={idx}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '16px',
                                width: '100%',
                                padding: '16px 20px',
                                background: optBg,
                                border: `2px solid ${optBorder}`,
                                borderRadius: '12px',
                                textAlign: 'left',
                                boxSizing: 'border-box'
                              }}
                            >
                              <span style={{
                                width: '32px',
                                height: '32px',
                                borderRadius: '50%',
                                background: isCorrectChoice ? '#10b981' : isStudentChoice ? '#ef4444' : 'var(--s1)',
                                color: isCorrectChoice || isStudentChoice ? '#fff' : 'var(--text)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 700,
                                fontSize: '0.9rem',
                                border: isCorrectChoice || isStudentChoice ? 'none' : '1px solid var(--border)',
                                flexShrink: 0
                              }}>
                                {String.fromCharCode(65 + idx)}
                              </span>
                              <span style={{ fontSize: '1rem', color: optTextColor, fontWeight: isCorrectChoice || isStudentChoice ? 600 : 400 }}>
                                {opt}
                              </span>
                              {tag}
                            </div>
                          );
                        }

                        // Live mode option button
                        const isSelected = answers[currentQ] === idx;
                        return (
                          <button
                            key={idx}
                            onClick={() => handleAnswer(idx)}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '16px',
                              width: '100%',
                              padding: '16px 20px',
                              background: isSelected ? 'var(--color-soft-orange)' : 'var(--s2)',
                              border: `1.5px solid ${isSelected ? 'var(--color-primary)' : 'var(--border)'}`,
                              borderRadius: '12px',
                              cursor: 'pointer',
                              textAlign: 'left',
                              transition: 'all 0.2s',
                              boxShadow: isSelected ? '0 0 0 3px rgba(196, 81, 26, 0.18)' : 'none'
                            }}
                          >
                            <span style={{
                              width: '32px',
                              height: '32px',
                              borderRadius: '50%',
                              background: isSelected ? 'var(--color-primary)' : 'var(--s1)',
                              color: isSelected ? '#fff' : 'var(--text)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 600,
                              fontSize: '0.9rem',
                              border: isSelected ? 'none' : '1px solid var(--border)'
                            }}>
                              {String.fromCharCode(65 + idx)}
                            </span>
                            <span style={{ fontSize: '1rem', color: isSelected ? 'var(--color-primary-hover)' : 'var(--text)', fontWeight: isSelected ? 600 : 400 }}>
                              {opt}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Evaluation Mode: Pedagogical Solution Card */}
                  {submitResult && (currRev?.explanation || currRev?.ai_insight) && (
                    <div style={{
                      marginTop: '22px',
                      background: 'var(--color-soft-orange)',
                      border: '1.5px solid var(--color-light-orange)',
                      borderRadius: '12px',
                      padding: '18px 22px'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                        <AIIcon size={18} />
                        <span style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--color-primary, #C4511A)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                          Verified Solution & Conceptual Rationale
                        </span>
                      </div>
                      <div style={{ fontSize: '0.96rem', color: 'var(--text, #f3f4f6)', lineHeight: '1.65', marginBottom: currRev?.ai_insight ? '10px' : '0' }}>
                        {currRev?.explanation}
                      </div>
                      {currRev?.ai_insight && (
                        <div style={{ fontSize: '0.85rem', color: 'var(--muted, #52525B)', borderTop: '1px solid var(--color-light-orange)', paddingTop: '8px', marginTop: '8px' }}>
                          <strong style={{ color: 'var(--color-primary)' }}>Examiner Note:</strong> {currRev.ai_insight}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Bottom Nav Row */}
            <div className="exam-nav-row">
              <button className="btn-outline exam-nav-btn" disabled={currentQ === 0} onClick={handlePrev}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6"/></svg>
                Previous
              </button>

              <div className="exam-nav-center">
                {submitResult ? (
                  (evalSummary?.incorrectCount ?? 0) > 0 && (
                    <button
                      type="button"
                      className="btn-outline"
                      onClick={handleNextMistake}
                      style={{
                        borderColor: 'rgba(239,68,68,0.6)',
                        color: 'var(--color-error-dark)',
                        background: 'rgba(239,68,68,0.1)',
                        fontWeight: 700,
                        fontSize: '0.82rem',
                        padding: '6px 14px'
                      }}
                    >
                      Priority Jump to Next Mistake
                    </button>
                  )
                ) : (
                  <button className="btn-skip" onClick={handleSkip}>Skip</button>
                )}
                <span className="q-position">{currentQ + 1} of {questions.length}</span>
              </div>

              {!submitResult && currentQ === questions.length - 1 ? (
                <button
                  className="btn-primary exam-nav-btn btn-submit-nav"
                  onClick={() => handleSubmitExam()}
                  disabled={submitting}
                  style={{
                    background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                    borderColor: '#059669',
                    color: '#ffffff',
                    fontWeight: 700,
                    boxShadow: '0 2px 10px rgba(16, 185, 129, 0.35)'
                  }}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}>
                    <path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/>
                  </svg>
                  {submitting ? 'Submitting...' : 'Submit'}
                </button>
              ) : (
                <button className="btn-primary exam-nav-btn" disabled={currentQ === questions.length - 1} onClick={handleNext}>
                  Next
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6"/></svg>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Comprehensive AI Diagnostic & Blueprint Analysis Modal (Opened via View Full AI Diagnostic button) */}
      {showAiModal && submitResult && evalSummary && (
        <div className="overlay" style={{ display: "flex", alignItems: "flex-start", padding: "30px 16px" }}>
          <div
            className="ai-report-modal"
            style={{
              maxHeight: '90vh',
              overflowY: 'auto'
            }}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', borderBottom: '1px solid var(--color-border)', paddingBottom: '20px', marginBottom: '24px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
                  <AIIcon size={28} />
                  <h2 style={{ fontSize: '1.6rem', fontWeight: 800, margin: 0, color: 'var(--text, #fff)' }}>
                    AI Performance & Syllabus Diagnostics
                  </h2>
                </div>
                <p style={{ margin: 0, color: 'var(--muted, #9ca3af)', fontSize: '0.9rem' }}>
                  {examName} • {subject} • KCET Diagnostic Evaluation
                </p>
              </div>
              <button
                type="button"
                className="btn-outline"
                onClick={() => setShowAiModal(false)}
                style={{ padding: '8px 16px', fontSize: '0.88rem', fontWeight: 700 }}
              >
                 Close Report
              </button>
            </div>

            {/* Security Violation Notice Banner */}
            {submitResult.autoSubmitted && (
              <div style={{
                padding: '16px 20px',
                background: 'rgba(239, 68, 68, 0.14)',
                border: '1.5px solid rgba(239, 68, 68, 0.5)',
                borderRadius: '12px',
                marginBottom: '22px',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                textAlign: 'left'
              }}>
                <span style={{ fontSize: '2.2rem' }}>Blocked</span>
                <div>
                  <div style={{ fontWeight: 800, color: 'var(--red-l, #f87171)', fontSize: '1.02rem' }}>
                    Exam Automatically Submitted (Security Violation)
                  </div>
                  <div style={{ fontSize: '0.86rem', color: 'var(--text)', marginTop: '4px', lineHeight: '1.4' }}>
                    {submitResult.violationReason || 'Your exam was automatically submitted due to a security violation.'}
                  </div>
                </div>
              </div>
            )}

            {/* Top Score Card */}
            <div style={{
              background: 'var(--color-soft-orange)',
              border: '1px solid var(--color-light-orange)',
              borderRadius: '14px',
              padding: '22px',
              marginBottom: '24px'
            }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '20px', alignItems: 'center' }}>
                <div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--muted, #9ca3af)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Overall Score</div>
                  <div style={{ fontSize: '2.6rem', fontWeight: 900, color: evalSummary.percentage >= 60 ? 'var(--green, #10b981)' : 'var(--yellow, #f59e0b)', lineHeight: 1.1, marginTop: '4px' }}>
                    {evalSummary.score} <span style={{ fontSize: '1.3rem', color: 'var(--muted, #9ca3af)', fontWeight: 500 }}>/ {evalSummary.total}</span>
                  </div>
                  <div style={{ fontSize: '0.92rem', color: 'var(--text, #fff)', fontWeight: 600, marginTop: '6px' }}>
                    {evalSummary.percentage}% Final Accuracy
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--muted, #9ca3af)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>AI Performance Band</div>
                  <div style={{ 
                    display: 'inline-block',
                    marginTop: '6px',
                    padding: '6px 14px',
                    borderRadius: '20px',
                    background: evalSummary.percentage >= 75 ? 'rgba(16,185,129,0.2)' : evalSummary.percentage >= 50 ? 'rgba(196, 81, 26, 0.25)' : 'rgba(239,68,68,0.2)',
                    color: evalSummary.percentage >= 75 ? 'var(--color-success-dark)' : evalSummary.percentage >= 50 ? 'var(--color-primary-hover)' : 'var(--color-error-dark)',
                    fontWeight: 700,
                    fontSize: '0.95rem',
                    border: `1px solid ${evalSummary.percentage >= 75 ? 'rgba(16,185,129,0.4)' : evalSummary.percentage >= 50 ? 'rgba(196, 81, 26, 0.4)' : 'rgba(239,68,68,0.4)'}`
                  }}>
                    Priority {evalSummary.band}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--muted, #9ca3af)', marginTop: '8px' }}>
                    {evalSummary.pacing}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', textAlign: 'center' }}>
                  <div style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.25)', borderRadius: '10px', padding: '10px' }}>
                    <div style={{ color: 'var(--green, #10b981)', fontWeight: 800, fontSize: '1.3rem' }}>                    {evalSummary.correctCount ?? '—'}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--muted, #9ca3af)' }}>Correct</div>
                  </div>
                  <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: '10px', padding: '10px' }}>
                    <div style={{ color: 'var(--red, #ef4444)', fontWeight: 800, fontSize: '1.3rem' }}>{evalSummary.incorrectCount ?? '—'}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--muted, #9ca3af)' }}>Incorrect</div>
                  </div>
                  <div style={{ background: 'rgba(156,163,175,0.1)', border: '1px solid rgba(156,163,175,0.25)', borderRadius: '10px', padding: '10px' }}>
                    <div style={{ color: 'var(--color-text-secondary)', fontWeight: 800, fontSize: '1.3rem' }}>{evalSummary.unansCount ?? '—'}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--muted, #9ca3af)' }}>Skipped</div>
                  </div>
                </div>
              </div>

              {/* AI Verdict Quote */}
              <div style={{ marginTop: '18px', padding: '12px 16px', background: 'var(--color-surface-raised)', border: '1px solid var(--color-border)', borderRadius: '10px', borderLeft: '4px solid var(--color-primary, #C4511A)' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--color-primary, #C4511A)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '4px' }}>
                  AI Evaluator Verdict
                </div>
                <div style={{ fontSize: '0.9rem', color: 'var(--text, #e5e7eb)', lineHeight: 1.5 }}>
                  "{evalSummary.verdict}"
                </div>
              </div>
            </div>

            {/* KCET Blueprint & Calculation vs Theory Diagnostic */}
            {(evalSummary.blueprintPerf || Object.keys(evalSummary.subtypeMap).length > 0) && (
              <div style={{
                background: 'var(--s2, #F1F5F9)',
                border: '1px solid var(--color-light-orange)',
                borderRadius: '14px',
                padding: '20px',
                marginBottom: '26px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '1.25rem' }}>Target</span>
                    <h3 style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: 'var(--text, #fff)' }}>
                      KCET Blueprint & Calculation Breakdown Diagnostic
                    </h3>
                  </div>
                  {evalSummary.blueprintPerf?.type && (
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, padding: '4px 10px', borderRadius: '12px', background: 'rgba(196, 81, 26, 0.2)', color: 'var(--color-primary, #C4511A)', border: '1px solid rgba(196, 81, 26, 0.4)' }}>
                      {evalSummary.blueprintPerf.type === 'physics' ? 'Physics 55% Calculations / 45% Theory Pattern' : 'Chemistry 10% Numericals / 90% Facts Pattern'}
                    </span>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '14px' }}>
                  {Object.entries(evalSummary.subtypeMap).map(([stKey, stData]) => {
                    const stPct = stData.accuracy_pct ?? 0;
                    const isHigh = stPct >= 70;
                    const isMed = stPct >= 40;
                    const barColor = isHigh ? '#10b981' : isMed ? '#f59e0b' : '#ef4444';

                    return (
                      <div key={stKey} style={{ background: 'var(--color-surface-secondary)', border: '1px solid var(--color-border)', borderRadius: '10px', padding: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text, #e5e7eb)' }}>
                            {stData.label || stKey.replace('_', ' ')}
                          </span>
                          <span style={{ fontSize: '0.8rem', fontWeight: 800, color: barColor }}>
                            {stPct}%
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: 'var(--muted, #9ca3af)', marginBottom: '6px' }}>
                          <span>{stData.correct} of {stData.total} correct</span>
                        </div>
                        <div style={{ width: '100%', height: '5px', background: 'var(--color-border)', borderRadius: '3px', overflow: 'hidden' }}>
                          <div style={{ width: `${Math.min(100, Math.max(0, stPct))}%`, height: '100%', background: barColor }}></div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {evalSummary.blueprintDiag && (
                  <div style={{ padding: '10px 14px', background: 'rgba(196, 81, 26, 0.08)', borderRadius: '8px', borderLeft: '3px solid var(--color-primary, #C4511A)', fontSize: '0.86rem', color: 'var(--text, #d1d5db)' }}>
                    <strong style={{ color: 'var(--color-primary, #C4511A)' }}>Blueprint Strategy:</strong> {evalSummary.blueprintDiag}
                  </div>
                )}
              </div>
            )}

            {/* Syllabus Topic Mastery Breakdown */}
            {Object.keys(evalSummary.topicMap).length > 0 && (
              <div style={{ marginBottom: '26px' }}>
                <h3 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: '14px', color: 'var(--text, #fff)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span>Analytics</span> Syllabus Topic Mastery Matrix
                </h3>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
                  {Object.entries(evalSummary.topicMap).map(([tName, tData]) => {
                    const tPct = tData.accuracy_pct ?? 0;
                    const level = tData.mastery_level || (tPct >= 75 ? 'Mastered' : tPct >= 50 ? 'Intermediate' : 'Review Needed');
                    const badgeColor = level === 'Mastered' ? '#10b981' : level === 'Intermediate' ? '#f59e0b' : '#ef4444';
                    const badgeBg = level === 'Mastered' ? 'rgba(16,185,129,0.15)' : level === 'Intermediate' ? 'rgba(245,158,11,0.15)' : 'rgba(239,68,68,0.15)';

                    return (
                      <div key={tName} style={{ background: 'var(--s2)', border: '1px solid var(--border)', borderRadius: '10px', padding: '14px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                          <span style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text, #fff)' }}>{tName}</span>
                          <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '3px 8px', borderRadius: '12px', background: badgeBg, color: badgeColor }}>
                            {level}
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--muted, #9ca3af)', marginBottom: '6px' }}>
                          <span>Accuracy: {tPct}%</span>
                          <span>{tData.correct}/{tData.total} correct</span>
                        </div>
                        <div style={{ width: '100%', height: '6px', background: 'var(--color-border)', borderRadius: '3px', overflow: 'hidden' }}>
                          <div style={{ width: `${Math.min(100, Math.max(0, tPct))}%`, height: '100%', background: badgeColor, transition: 'width 0.4s ease' }}></div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Action Plan */}
            {evalSummary.actionPlan.length > 0 && (
              <div style={{
                background: 'rgba(245,158,11,0.08)',
                border: '1px solid rgba(245,158,11,0.25)',
                borderRadius: '12px',
                padding: '18px 20px',
                marginBottom: '26px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
                  <AIIcon size={18} />
                  <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: 'var(--color-warning-dark)' }}>
                    Targeted AI Revision Action Plan
                  </h3>
                </div>
                <ul style={{ margin: 0, paddingLeft: '20px', color: 'var(--text, #e5e7eb)', fontSize: '0.88rem', lineHeight: 1.6 }}>
                  {evalSummary.actionPlan.map((step, sIdx) => (
                    <li key={sIdx} style={{ marginBottom: '6px' }}>{step}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Modal Footer Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '28px', borderTop: '1px solid var(--color-border)', paddingTop: '20px' }}>
              <button
                type="button"
                className="btn-outline"
                onClick={() => setShowAiModal(false)}
                style={{ padding: '10px 20px', fontSize: '0.9rem' }}
              >
                Back to Question Reviews
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => navigate('/dashboard')}
                style={{ padding: '10px 24px', fontSize: '0.9rem', fontWeight: 700 }}
              >
                Go to Student Dashboard →
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default Exam;
