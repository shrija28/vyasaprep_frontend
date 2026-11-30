import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { Skeleton } from '../../components';
import { AlertIcon, ExamIcon } from '../../components/icons';
import { extractStudentName, generateStudentId } from '../../utils/studentId';
import { normalizeExamSubjects, subscribeToExamChanges } from '../../utils/examStore';
import {
  findStudentExamResult,
  flattenStudentExams,
  getQuestionReviewStatus,
  getStudentExamState,
} from '../../utils/studentExamAccess';

const getResultValue = (record, keys) => {
  for (const key of keys) {
    const value = record?.[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
};

const formatExamDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
};

const formatTimeTaken = (result) => {
  const formatted = getResultValue(result, ['time_taken']);
  const rawSeconds = result?.time_taken_sec ?? formatted;
  const seconds = Number(rawSeconds);
  if (!Number.isFinite(seconds)) return formatted ?? '—';
  return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
};

const formatPercentageValue = (value) => {
  if (value === undefined || value === null || value === '') return '—';
  const formatted = String(value).trim();
  return formatted.endsWith('%') ? formatted : `${formatted}%`;
};

const StudentInstitutionExams = () => {
  const {
    studentProfile,
    studentDashboardStats,
    dashboardStatsLoading,
    dashboardStatsError,
    refreshStudentDashboardStats,
  } = useOutletContext();
  const [subjects, setSubjects] = useState([]);
  const [examHistory, setExamHistory] = useState([]);
  const studentName = extractStudentName(studentProfile);
  const studentId = studentProfile ? generateStudentId(studentProfile) : '—';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [selectedResult, setSelectedResult] = useState(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const reviewRequestRef = useRef(0);
  const [selectedExamDetails, setSelectedExamDetails] = useState(null);
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [historySearchQuery, setHistorySearchQuery] = useState('');

  const fetchProfileAndExams = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/student/exams', { credentials: 'include' });
      if (!res.ok) throw new Error('Unable to load exams permitted for this student.');
      const data = await res.json();
      const fetchedList = flattenStudentExams(data);

      const publishedList = fetchedList.filter((ex) => ex && ex.is_published !== false);
      const parsedSubjects = normalizeExamSubjects(publishedList);
      setSubjects(parsedSubjects);
    } catch (err) {
      console.error('Error fetching student exams:', err);
      setSubjects([]);
      setError(err.message || 'Unable to load exams.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenResult = async (result) => {
    const requestId = ++reviewRequestRef.current;
    setSelectedResult(result);
    setReviewError('');
    const submissionId = getResultValue(result, ['id', 'submission_id', 'attempt_id']);
    if (!submissionId) {
      setReviewError('Submission details are unavailable for this result.');
      setReviewLoading(false);
      return;
    }

    setReviewLoading(true);
    try {
      const response = await fetch(
        `/api/student/submissions/${encodeURIComponent(submissionId)}`,
        { credentials: 'include' }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || 'Unable to load the answer review for this submission.');
      }

      const detail = data.submission || data;
      if (requestId === reviewRequestRef.current) {
        setSelectedResult({
          ...result,
          ...detail,
          question_review: detail.question_reviews || detail.question_review || [],
        });
      }
    } catch (err) {
      if (requestId === reviewRequestRef.current) {
        setReviewError(err.message || 'Unable to load the answer review for this submission.');
      }
    } finally {
      if (requestId === reviewRequestRef.current) setReviewLoading(false);
    }
  };

  useEffect(() => {
    fetchProfileAndExams();

    const unsubscribe = subscribeToExamChanges(() => {
      fetchProfileAndExams();
    });

    const handleUpdate = () => {
      fetchProfileAndExams();
    };

    window.addEventListener('exam-submitted', handleUpdate);
    window.addEventListener('exam-completed', handleUpdate);
    window.addEventListener('storage', handleUpdate);

    return () => {
      unsubscribe();
      window.removeEventListener('exam-submitted', handleUpdate);
      window.removeEventListener('exam-completed', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  useEffect(() => {
    if (dashboardStatsLoading) {
      setHistoryLoading(true);
      return;
    }

    const history = studentDashboardStats?.examHistory ?? studentDashboardStats?.exam_history;
    if (Array.isArray(history)) {
      setExamHistory(history);
      setHistoryError('');
    } else {
      setHistoryError(dashboardStatsError || 'Previous exam results are unavailable.');
    }
    setHistoryLoading(false);
  }, [dashboardStatsError, dashboardStatsLoading, studentDashboardStats]);

  const subjectButtons = useMemo(() => {
    const base = ['ALL', 'Biology', 'Physics', 'Chemistry', 'Mathematics'];
    return base.map((subject) => {
      const count = subject === 'ALL'
        ? subjects.reduce((sum, group) => sum + (group.exams?.length || 0), 0)
        : (subjects.find((group) => group.subject.toLowerCase() === subject.toLowerCase())?.exams?.length || 0);
      return { subject, count };
    });
  }, [subjects]);

  const filteredExamsList = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return subjects
      .map((group) => ({
        ...group,
        exams: (group.exams || []).filter((exam) => {
          const matchesSubject = selectedSubjectFilter === 'ALL' || group.subject.toLowerCase() === selectedSubjectFilter.toLowerCase();
          const textMatch = !query || [
            exam.exam_name,
            group.subject,
            exam.assigned_set_label,
            exam.assigned_set_id,
          ].some((value) => String(value || '').toLowerCase().includes(query));
          return matchesSubject && textMatch;
        }),
      }))
      .filter((group) => group.exams.length > 0);
  }, [subjects, selectedSubjectFilter, searchQuery]);

  const filteredExamHistory = useMemo(() => {
    const query = historySearchQuery.trim().toLowerCase();
    return examHistory.filter((result) => {
      if (!result) return false;
      if (!query) return true;
      return [
        result.exam_name,
        result.name,
        result.subject,
        result.subject_name,
      ].some((value) => String(value || '').toLowerCase().includes(query));
    });
  }, [examHistory, historySearchQuery]);

  const selectedDetailsExam = selectedExamDetails?.exam;
  const selectedDetailsResult = selectedExamDetails?.result;
  const scheduledDate = selectedDetailsExam
    ? [selectedDetailsExam.scheduled_start, selectedDetailsExam.scheduled_end]
      .filter(Boolean)
      .map(formatExamDate)
      .join(' – ') || '—'
    : '—';
  const submittedDate = formatExamDate(getResultValue(
    selectedDetailsResult,
    ['submitted_at', 'completed_at', 'timestamp', 'date']
  ));
  const attemptsUsed = getResultValue(selectedDetailsExam, ['attempts_used']);
  const submissionId = getResultValue(selectedDetailsResult, ['submission_id', 'attempt_id'])
    ?? getResultValue(selectedDetailsExam, ['submission_id']);
  const timeTaken = formatTimeTaken(selectedDetailsResult);
  const scoreValue = getResultValue(selectedResult, ['score_obtained', 'score']);
  const maxScore = getResultValue(selectedResult, ['total_marks', 'max_score']);
  const scoreIsPercentage = typeof scoreValue === 'string' && /%\s*$/.test(scoreValue);
  const scoreDisplay = scoreIsPercentage
    ? '—'
    : scoreValue == null ? '—' : maxScore == null ? scoreValue : `${scoreValue} / ${maxScore}`;
  const percentageDisplay = formatPercentageValue(getResultValue(selectedResult, ['percentage', 'score_pct']));

  return (
    <>
      <div className="bg-mesh"></div>

      <div className="direct-student-dashboard" style={{ maxWidth: '1440px', width: '100%', boxSizing: 'border-box', margin: '0 auto', padding: '30px 20px 80px', minHeight: '80vh' }}>
        <div style={{ marginBottom: '28px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 12px', borderRadius: '20px', background: 'var(--color-soft-orange)', color: 'var(--color-primary)', fontSize: '0.82rem', fontWeight: 700, marginBottom: '10px' }}>
              <ExamIcon size={16} /> STUDENT EXAMS
            </div>
            <h1 style={{ fontSize: '2.1rem', fontWeight: 800, color: 'var(--text)', margin: '0 0 8px 0', letterSpacing: '-0.5px' }}>
              My <span style={{ color: 'var(--color-primary)' }}>Exams</span>
            </h1>
            <p style={{ fontSize: '0.95rem', color: 'var(--muted)', margin: 0 }}>
              Exams available to your account for <strong>{studentName}</strong>{studentId !== '—' && <> (Student ID: <strong style={{ color: 'var(--purple-l)' }}>{studentId}</strong>)</>}
            </p>
          </div>
        </div>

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
          gap: '16px',
        }}>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {subjectButtons.map(({ subject, count }) => {
              const isActive = selectedSubjectFilter === subject;

              return (
                <button
                  key={subject}
                  type="button"
                  onClick={() => setSelectedSubjectFilter(subject)}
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
                    transition: 'all 0.2s ease',
                  }}
                >
                  <span>{subject === 'ALL' ? 'All Subjects' : subject}</span>
                  <span style={{
                    fontSize: '0.72rem',
                    padding: '1px 6px',
                    borderRadius: '10px',
                    background: isActive ? 'rgba(196, 81, 26, 0.15)' : 'rgba(0,0,0,0.04)',
                    color: isActive ? '#fff' : 'var(--muted)',
                  }}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ minWidth: '240px', flex: '1 1 240px', maxWidth: '340px' }}>
            <input
              type="text"
              aria-label="Search exams by name"
              placeholder="Search test by name..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="text-input"
              style={{
                width: '100%',
                padding: '8px 14px',
                borderRadius: '10px',
                fontSize: '0.88rem',
                background: 'var(--s2)',
                border: '1px solid var(--border)',
              }}
            />
          </div>
        </div>

        {error && (
          <div style={{ padding: '16px 20px', background: 'rgba(239,68,68,0.1)', border: '1px solid var(--red)', borderRadius: '12px', color: 'var(--red)', marginBottom: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <AlertIcon size={18} style={{ color: 'var(--color-error)' }} />
              {error}
            </span>
            <button type="button" className="btn-outline small" onClick={fetchProfileAndExams}>Retry</button>
          </div>
        )}

        {!loading && historyLoading && (
          <div role="status" style={{ marginBottom: '18px', color: 'var(--muted)' }}>
            Loading previous exam results…
          </div>
        )}
        {!loading && historyError && (
          <div role="alert" style={{ padding: '14px 18px', background: 'rgba(239,68,68,0.08)', border: '1px solid var(--red)', borderRadius: '12px', color: 'var(--red)', marginBottom: '18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span>{historyError}</span>
            <button type="button" className="btn-outline small" onClick={refreshStudentDashboardStats} disabled={historyLoading}>
              {historyLoading ? 'Retrying…' : 'Retry Results'}
            </button>
          </div>
        )}
        {!loading && !historyLoading && !historyError && examHistory.length === 0 && (
          <div role="status" style={{ marginBottom: '18px', color: 'var(--muted)' }}>
            No previous exam submissions yet.
          </div>
        )}

        {loading && (
          <div role="status" aria-busy="true" aria-label="Loading available student exams" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '20px' }}>
            {[0, 1, 2].map((index) => <Skeleton variant="card" key={index} />)}
          </div>
        )}

        {!loading && !error && filteredExamsList.length === 0 && (
          <div style={{
            background: 'var(--s1)',
            border: '1px solid var(--border)',
            borderRadius: '16px',
            padding: '60px 20px',
            textAlign: 'center',
            color: 'var(--muted)',
          }}>
            <div style={{ marginBottom: '14px', color: 'var(--color-primary)' }}><ExamIcon size={40} /></div>
            <h3 style={{ fontSize: '1.25rem', color: 'var(--text)', marginBottom: '8px', fontWeight: 700 }}>
              {searchQuery || selectedSubjectFilter !== 'ALL' ? 'No Matching Exams Found' : 'No Published Exams Available'}
            </h3>
            <p style={{ maxWidth: '420px', margin: '0 auto', fontSize: '0.9rem', lineHeight: 1.5 }}>
              {searchQuery || selectedSubjectFilter !== 'ALL'
                ? 'Try changing your subject filter or search keyword to find available exams.'
                : 'No exams are currently assigned or published for your account.'}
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

        {!loading && filteredExamsList.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '20px' }}>
            {filteredExamsList.flatMap(({ subject, exams }) =>
              exams.map((exam) => {
                const assignedSet = exam.sets?.find((set) => set.exam_set_id === exam.assigned_set_id);
                const examState = getStudentExamState(exam);
                const result = findStudentExamResult(exam, examHistory);
                const isCompleted = examState === 'completed';
                const isRetakeAvailable = examState === 'retake';

                const badgeColor = subject === 'Biology'
                  ? { bg: 'rgba(5,150,105,0.12)', text: '#059669', border: 'rgba(5,150,105,0.3)' }
                  : subject === 'Physics'
                    ? { bg: 'rgba(37,99,235,0.12)', text: '#2563eb', border: 'rgba(37,99,235,0.3)' }
                    : subject === 'Chemistry'
                      ? { bg: 'rgba(196, 81, 26, 0.12)', text: '#C4511A', border: 'rgba(196, 81, 26, 0.3)' }
                      : { bg: 'rgba(217,119,6,0.12)', text: '#d97706', border: 'rgba(217,119,6,0.3)' };

                return (
                  <div
                    key={exam.exam_id || exam.id || `${subject}-${exam.exam_name}-${exam.assigned_set_id || 'set'}`}
                    style={{
                      background: 'var(--s1)',
                      border: isCompleted || isRetakeAvailable ? '1px solid rgba(16,185,129,0.35)' : '1px solid var(--border)',
                      borderRadius: '16px',
                      padding: '22px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '16px',
                      transition: 'all 0.25s ease',
                      boxShadow: 'var(--shadow)',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            background: badgeColor.bg,
                            color: badgeColor.text,
                            border: `1px solid ${badgeColor.border}`,
                          }}>
                            {subject}
                          </span>
                          {(isCompleted || isRetakeAvailable) && (
                            <span style={{
                              padding: '3px 8px',
                              borderRadius: '4px',
                              background: 'rgba(16, 185, 129, 0.15)',
                              color: '#10b981',
                              border: '1px solid rgba(16, 185, 129, 0.3)',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                            }}>
                              {isCompleted ? 'Completed' : 'Retake Available'}
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px' }}>
                          {exam.duration_minutes || 60} Mins
                        </span>
                      </div>

                      <h3 style={{ fontSize: '1.18rem', fontWeight: 700, color: 'var(--text)', margin: '0 0 10px 0', lineHeight: 1.4 }}>
                        {exam.exam_name || `${subject} Mock Exam`}
                      </h3>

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
                        marginBottom: '8px',
                      }}>
                        <div>
                          <span>Questions:</span>{' '}
                          <strong style={{ color: 'var(--text)' }}>{exam.question_count || 60} MCQs</strong>
                        </div>
                        <div>
                          <span>Max Marks:</span>{' '}
                          <strong style={{ color: 'var(--text)' }}>{exam.total_marks || 60} Marks</strong>
                        </div>
                        <div>
                          <span>Duration:</span>{' '}
                          <strong style={{ color: 'var(--color-primary)' }}>{exam.duration_minutes || 60} Mins</strong>
                        </div>
                        <div>
                          <span>Set:</span>{' '}
                          <strong style={{ color: 'var(--text)' }}>{assignedSet?.set_label || exam.assigned_set_label || 'A'}</strong>
                        </div>
                      </div>

                      {exam.scheduled_end && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: '4px' }}>
                          Due {new Date(exam.scheduled_end).toLocaleDateString()}
                        </div>
                      )}
                    </div>

                    <div>
                      {examState === 'available' && assignedSet ? (
                        <Link
                          to={`/exam?set=${encodeURIComponent(exam.assigned_set_id)}&subject=${encodeURIComponent(subject)}&name=${encodeURIComponent(exam.exam_name || subject)}&label=${encodeURIComponent(exam.assigned_set_label || assignedSet.set_label || 'A')}`}
                          className="btn-primary"
                          style={{ width: '100%', justifyContent: 'center', padding: '10px 16px', fontSize: '0.92rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
                        >
                          Start Exam →
                        </Link>
                      ) : examState === 'retake' && assignedSet ? (
                        <div style={{ display: 'grid', gridTemplateColumns: result ? 'repeat(2, minmax(0, 1fr))' : '1fr', gap: '8px' }}>
                          <Link
                            to={`/exam?set=${encodeURIComponent(exam.assigned_set_id)}&subject=${encodeURIComponent(subject)}&name=${encodeURIComponent(exam.exam_name || subject)}&label=${encodeURIComponent(exam.assigned_set_label || assignedSet.set_label || 'A')}`}
                            className="btn-primary"
                            style={{ minWidth: 0, justifyContent: 'center', padding: '10px 8px', fontSize: '0.84rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
                          >
                            Retake Exam →
                          </Link>
                          {result && (
                            <button
                              type="button"
                              className="btn-outline"
                              onClick={() => handleOpenResult(result)}
                              style={{ minWidth: 0, justifyContent: 'center', padding: '10px 8px', fontSize: '0.84rem' }}
                            >
                              View Result
                            </button>
                          )}
                        </div>
                      ) : isCompleted ? (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                          <button
                            type="button"
                            className="btn-outline"
                            onClick={() => setSelectedExamDetails({ exam, subject, result, examState })}
                            style={{ minWidth: 0, justifyContent: 'center', padding: '10px 8px', fontSize: '0.84rem' }}
                          >
                            View Details
                          </button>
                          <button
                            type="button"
                            className="btn-primary"
                            disabled={!result}
                            title={!result ? 'Result data is not available for this exam.' : undefined}
                            onClick={() => handleOpenResult(result)}
                            style={{ minWidth: 0, justifyContent: 'center', padding: '10px 8px', fontSize: '0.84rem' }}
                          >
                            View Result
                          </button>
                        </div>
                      ) : result ? (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                          <button
                            type="button"
                            className="btn-primary"
                            disabled
                            style={{ minWidth: 0, opacity: 0.5, cursor: 'not-allowed', justifyContent: 'center', padding: '10px 8px', fontSize: '0.84rem' }}
                          >
                            {examState === 'upcoming' ? 'Not Started' : examState === 'expired' ? 'Expired' : 'Unavailable'}
                          </button>
                          <button
                            type="button"
                            className="btn-outline"
                            onClick={() => handleOpenResult(result)}
                            style={{ minWidth: 0, justifyContent: 'center', padding: '10px 8px', fontSize: '0.84rem' }}
                          >
                            View Result
                          </button>
                        </div>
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
              }),
            )}
          </div>
        )}

        {!historyLoading && !historyError && examHistory.length > 0 && (
          <section className="section-card results-card student-history-card" aria-labelledby="student-exam-history-heading" style={{ marginTop: '32px' }}>
            <div className="results-header">
              <div>
                <h3 id="student-exam-history-heading">My Exam History ({filteredExamHistory.length})</h3>
                <p style={{ margin: '5px 0 0', color: 'var(--muted)', fontSize: '0.86rem' }}>Completed submissions and their saved results</p>
              </div>
              <div className="results-search" style={{ maxWidth: '280px' }} role="search">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="search"
                  className="search-input"
                  aria-label="Search exam history by subject or exam"
                  placeholder="Search subject or exam..."
                  value={historySearchQuery}
                  onChange={(event) => setHistorySearchQuery(event.target.value)}
                />
              </div>
              <button type="button" className="btn-outline small" onClick={refreshStudentDashboardStats} disabled={historyLoading}>
                Refresh history
              </button>
            </div>
            <div className="table-scroll">
              <table className="results-table student-exam-history-table">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Exam</th>
                    <th>Score</th>
                    <th>Time</th>
                    <th>Status</th>
                    <th>Date</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredExamHistory.length > 0 ? filteredExamHistory.map((result, index) => {
                    const id = getResultValue(result, ['id', 'submission_id', 'attempt_id']);
                    const score = getResultValue(result, ['score_obtained', 'score']);
                    const total = getResultValue(result, ['total_marks', 'max_score']);
                    const percentage = getResultValue(result, ['percentage', 'score_pct']);
                    const date = getResultValue(result, ['submitted_at', 'completed_at', 'timestamp', 'date']);
                    const status = String(getResultValue(result, ['status', 'result_status', 'outcome']) || '—').trim();
                    const normalizedStatus = status.toLowerCase();
                    const isPercentageScore = typeof score === 'string' && /%\s*$/.test(score);
                    const scoreLabel = isPercentageScore
                      ? score.trim()
                      : score == null
                        ? percentage == null ? 'Score unavailable' : formatPercentageValue(percentage)
                        : `${score}${total == null ? '' : ` / ${total}`}${percentage == null || total == null ? '' : ` · ${formatPercentageValue(percentage)}`}`;
                    const subject = getResultValue(result, ['subject', 'subject_name']) || '—';
                    const examName = getResultValue(result, ['exam_name', 'name']) || 'Completed exam';

                    return (
                      <tr key={id || `${examName}-${index}`}>
                        <td><strong>{subject}</strong></td>
                        <td>{examName}</td>
                        <td>{scoreLabel}</td>
                        <td>{formatTimeTaken(result)}</td>
                        <td>
                          <span className={`history-status-badge ${normalizedStatus === 'pass' ? 'is-pass' : normalizedStatus === 'fail' ? 'is-fail' : 'is-neutral'}`}>
                            {status}
                          </span>
                        </td>
                        <td>{date ? formatExamDate(date) : '—'}</td>
                        <td>
                          <button
                            type="button"
                            className="btn-outline small"
                            disabled={!id}
                            title={!id ? 'Submission details are unavailable for this result.' : undefined}
                            onClick={() => handleOpenResult(result)}
                          >
                            View Result
                          </button>
                        </td>
                      </tr>
                    );
                  }) : (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '36px', color: 'var(--muted)' }}>
                        No exam history matches your search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {selectedExamDetails && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 2000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '12px',
            background: 'rgba(10, 14, 24, 0.74)',
          }}
          onClick={() => setSelectedExamDetails(null)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="student-exam-details-title"
            onClick={(event) => event.stopPropagation()}
            style={{
              width: 'min(640px, 100%)',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxSizing: 'border-box',
              padding: 'clamp(16px, 4vw, 24px)',
              border: '1px solid rgba(15, 23, 42, 0.08)',
              borderRadius: '18px',
              background: '#ffffff',
              boxShadow: '0 28px 64px rgba(15, 23, 42, 0.35)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', marginBottom: '20px' }}>
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.12em', color: '#C4511A' }}>
                  Exam Details
                </div>
                <h2 id="student-exam-details-title" style={{ margin: '6px 0 0', fontSize: 'clamp(1.2rem, 4vw, 1.5rem)', color: '#15151D', overflowWrap: 'anywhere' }}>
                  {selectedDetailsExam.exam_name || `${selectedExamDetails.subject} Mock Exam`}
                </h2>
              </div>
              <button
                type="button"
                className="btn-outline"
                onClick={() => setSelectedExamDetails(null)}
                style={{ flex: '0 0 auto', padding: '8px 12px' }}
              >
                Close
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              {[
                ['Subject', selectedExamDetails.subject || '—'],
                ['Status', selectedExamDetails.examState === 'completed' ? 'Completed' : selectedExamDetails.examState],
                ['Scheduled', scheduledDate],
                ['Submitted', submittedDate],
                ['Assigned Set', selectedDetailsExam.assigned_set_label || '—'],
                ['Attempts Used', attemptsUsed ?? '—'],
                ['Submission ID', submissionId ?? '—'],
                ['Time Taken', timeTaken ?? '—'],
              ].map(([label, value]) => (
                <div key={label} style={{ minWidth: 0, padding: '14px', border: '1px solid rgba(148,163,184,0.2)', borderRadius: '12px', background: '#F8FAFC' }}>
                  <div style={{ color: '#52525B', fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    {label}
                  </div>
                  <div style={{ marginTop: '6px', color: '#15151D', fontSize: '0.92rem', fontWeight: 700, overflowWrap: 'anywhere' }}>
                    {value}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {selectedResult && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(10, 14, 24, 0.74)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', zIndex: 2000 }}>
          <div style={{ width: 'min(980px, 100%)', maxHeight: '90vh', overflowY: 'auto', background: '#ffffff', borderRadius: '18px', boxShadow: '0 28px 64px rgba(15, 23, 42, 0.35)', border: '1px solid rgba(15, 23, 42, 0.08)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '20px 24px', borderBottom: '1px solid rgba(15, 23, 42, 0.08)' }}>
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.12em', color: '#C4511A' }}>Exam Result</div>
                <h2 style={{ margin: '6px 0 0', fontSize: '1.6rem', color: '#15151D' }}>{selectedResult.exam_name || selectedResult.name || 'Exam Result'}</h2>
              </div>
              <button type="button" onClick={() => {
                reviewRequestRef.current += 1;
                setReviewLoading(false);
                setSelectedResult(null);
                setReviewError('');
              }} style={{ border: '1px solid rgba(21, 21, 29, 0.2)', background: '#fff', color: '#15151D', borderRadius: '10px', padding: '8px 12px', fontWeight: 700, cursor: 'pointer' }}>
                Close
              </button>
            </div>

            <div style={{ padding: '24px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '22px' }}>
                <div style={{ background: '#FFF7F0', borderRadius: '12px', padding: '16px', border: '1px solid rgba(196, 81, 26, 0.14)' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#6B7280' }}>Subject</div>
                  <div style={{ marginTop: '8px', fontSize: '1.1rem', fontWeight: 800, color: '#15151D' }}>{selectedResult.subject || selectedResult.subject_name || '—'}</div>
                </div>
                <div style={{ background: '#F8FAFC', borderRadius: '12px', padding: '16px', border: '1px solid rgba(148,163,184,0.18)' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#6B7280' }}>Score</div>
                  <div style={{ marginTop: '8px', fontSize: '1.1rem', fontWeight: 800, color: '#15151D' }}>
                    {scoreDisplay}
                  </div>
                </div>
                <div style={{ background: '#F8FAFC', borderRadius: '12px', padding: '16px', border: '1px solid rgba(148,163,184,0.18)' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#6B7280' }}>Percentage</div>
                  <div style={{ marginTop: '8px', fontSize: '1.1rem', fontWeight: 800, color: '#C4511A' }}>
                    {percentageDisplay}
                  </div>
                </div>
                <div style={{ background: '#F8FAFC', borderRadius: '12px', padding: '16px', border: '1px solid rgba(148,163,184,0.18)' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#6B7280' }}>Time Taken</div>
                  <div style={{ marginTop: '8px', fontSize: '1.1rem', fontWeight: 800, color: '#15151D' }}>
                    {formatTimeTaken(selectedResult)}
                  </div>
                </div>
                <div style={{ background: '#F8FAFC', borderRadius: '12px', padding: '16px', border: '1px solid rgba(148,163,184,0.18)' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#6B7280' }}>Total Questions</div>
                  <div style={{ marginTop: '8px', fontSize: '1.1rem', fontWeight: 800, color: '#15151D' }}>
                    {selectedResult.total_questions ?? '—'}
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '24px' }}>
                <div style={{ background: '#EFFDF5', borderRadius: '12px', padding: '14px', border: '1px solid rgba(16,185,129,0.2)' }}>
                  <div style={{ color: '#10B981', fontWeight: 700 }}>Correct</div>
                  <div style={{ marginTop: '4px', fontSize: '1.1rem', fontWeight: 800 }}>{selectedResult.correct_count ?? selectedResult.correct_answers ?? '—'}</div>
                </div>
                <div style={{ background: '#FEF2F2', borderRadius: '12px', padding: '14px', border: '1px solid rgba(239,68,68,0.2)' }}>
                  <div style={{ color: '#EF4444', fontWeight: 700 }}>Wrong</div>
                  <div style={{ marginTop: '4px', fontSize: '1.1rem', fontWeight: 800 }}>{selectedResult.incorrect_count ?? selectedResult.wrong_count ?? selectedResult.wrong_answers ?? '—'}</div>
                </div>
                <div style={{ background: '#FFF7ED', borderRadius: '12px', padding: '14px', border: '1px solid rgba(234,179,8,0.25)' }}>
                  <div style={{ color: '#D97706', fontWeight: 700 }}>Unanswered</div>
                  <div style={{ marginTop: '4px', fontSize: '1.1rem', fontWeight: 800 }}>{selectedResult.unanswered_count ?? selectedResult.skipped_count ?? '—'}</div>
                </div>
                <div style={{ background: '#F8FAFC', borderRadius: '12px', padding: '14px', border: '1px solid rgba(148,163,184,0.2)' }}>
                  <div style={{ color: '#52525B', fontWeight: 700 }}>Submitted</div>
                  <div style={{ marginTop: '4px', fontSize: '1rem', fontWeight: 700 }}>{formatExamDate(selectedResult.submitted_at ?? selectedResult.completed_at ?? selectedResult.timestamp ?? selectedResult.date)}</div>
                </div>
              </div>

              <div style={{ borderTop: '1px solid rgba(15, 23, 42, 0.08)', paddingTop: '18px' }}>
                <h3 style={{ margin: '0 0 12px', fontSize: '1.15rem', color: '#15151D' }}>Question Review</h3>
                {reviewLoading ? (
                  <div role="status">Loading the saved answer review…</div>
                ) : reviewError ? (
                  <div role="alert">{reviewError}</div>
                ) : Array.isArray(selectedResult.question_review) && selectedResult.question_review.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    {selectedResult.question_review.map((item, index) => {
                      const questionText = item.question_text || item.question || item.text || `Question ${index + 1}`;
                      const studentAnswer = item.selected_answer ?? item.student_answer ?? item.user_answer ?? item.selected_option ?? item.answer;
                      const correctAnswer = item.correct_answer ?? item.correct_option ?? item.answer_key ?? item.correct_option_label;
                      const explanation = item.explanation ?? item.solution ?? item.rationale ?? item.reason;
                      const reviewStatus = getQuestionReviewStatus(item);
                      const statusLabels = {
                        correct: '✓ Correct',
                        wrong: '✗ Wrong',
                        unanswered: '— Unanswered',
                        ungradable: 'Result unavailable',
                        unknown: 'Status unavailable',
                      };
                      const status = statusLabels[reviewStatus];

                      return (
                        <div key={index} style={{ padding: '16px', background: '#F8FAFC', borderRadius: '12px', border: '1px solid rgba(148,163,184,0.2)' }}>
                          <div style={{ fontWeight: 800, color: '#15151D', marginBottom: '8px' }}>Question {index + 1}</div>
                          <div style={{ marginBottom: '10px', color: '#0F172A', lineHeight: 1.6 }}>{questionText}</div>
                          <div style={{ display: 'grid', gap: '10px' }}>
                            <div><strong>Your Answer:</strong> {studentAnswer ?? 'Not provided by backend'}</div>
                            <div><strong>Correct Answer:</strong> {correctAnswer ?? 'Not provided by backend'}</div>
                            <div><strong>Status:</strong> {status}</div>
                            {(item.marks_awarded !== undefined || item.marks !== undefined) && (
                              <div><strong>Marks Awarded:</strong> {item.marks_awarded ?? '—'} / {item.marks ?? '—'}</div>
                            )}
                            {explanation ? <div><strong>Explanation:</strong> {explanation}</div> : <div><strong>Explanation:</strong> Not provided by backend</div>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ background: '#FFF7F0', borderRadius: '12px', border: '1px solid rgba(196, 81, 26, 0.15)', padding: '18px', color: '#15151D' }}>
                    <strong>Question-level result review is unavailable from the backend for this attempt.</strong>
                    <div style={{ marginTop: '8px', color: '#52525B' }}>Only the real summary data is available, so the frontend is showing the score breakdown without fabricated answer-level details.</div>
                  </div>
                )}
              </div>
            </div>

          </div>
        </div>
      )}
    </>
  );
};

export default StudentInstitutionExams;
