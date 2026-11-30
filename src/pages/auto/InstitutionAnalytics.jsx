import React, { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChartIcon, ExamIcon, StudentsIcon } from '../../components/icons';

const InstitutionAnalytics = () => {
  const [searchParams] = useSearchParams();
  const examId = (searchParams.get('exam_id') || '').trim();

  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    setAnalytics(null);
    try {
      const url = examId
        ? `/api/institution/content/analytics?exam_id=${encodeURIComponent(examId)}`
        : '/api/institution/content/analytics';

      const res = await fetch(url, { credentials: 'include', cache: 'no-store' });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const apiMsg = data?.message || data?.detail?.message || data?.detail;
        if (res.status === 403) {
          setError(typeof apiMsg === 'string' ? apiMsg : 'Access denied: you cannot view results for this exam.');
        } else if (res.status === 404) {
          setError(typeof apiMsg === 'string' ? apiMsg : 'Exam not found.');
        } else {
          setError(typeof apiMsg === 'string' ? apiMsg : 'Unable to load analytics data.');
        }
        setAnalytics(null);
        return;
      }

      const formattedStudents = Array.isArray(data?.students)
        ? data.students.map((s) => ({
            student_id: s.student_id || String(s.email || s.display_name || ''),
            display_name: s.display_name || s.name || 'Student',
            email: s.email || '',
            total_attempts: Number(s.total_attempts ?? s.attempts ?? 0),
            average_score: Math.round(Number(s.average_score ?? 0)),
            marks_obtained: s.marks_obtained !== undefined ? Number(s.marks_obtained) : undefined,
            total_marks: s.total_marks !== undefined ? Number(s.total_marks) : undefined,
            submitted_at: s.submitted_at || null,
          }))
        : [];

      formattedStudents.sort((a, b) => b.average_score - a.average_score || b.total_attempts - a.total_attempts);

      const totalSubmissionsCount = Number(data?.total_submissions ?? data?.submissions_count ?? 0);
      const totalStudentsCount = Number(data?.total_students ?? data?.students_count ?? formattedStudents.length);
      const overallAvg = data?.average_score !== undefined
        ? Math.round(Number(data.average_score))
        : (formattedStudents.length > 0
          ? Math.round(formattedStudents.reduce((a, s) => a + s.average_score, 0) / formattedStudents.length)
          : 0);

      setAnalytics({
        total_students: totalStudentsCount,
        total_submissions: totalSubmissionsCount,
        average_score: overallAvg,
        students: formattedStudents,
        exam: data?.exam || null,
      });
    } catch {
      setError('Network error loading analytics data');
      setAnalytics(null);
    } finally {
      setLoading(false);
    }
  }, [examId]);

  useEffect(() => {
    fetchAnalytics();

    const handleUpdate = () => {
      fetchAnalytics();
    };

    window.addEventListener('exam-submitted', handleUpdate);
    window.addEventListener('exam-completed', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    window.addEventListener('focus', handleUpdate);

    return () => {
      window.removeEventListener('exam-submitted', handleUpdate);
      window.removeEventListener('exam-completed', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
      window.removeEventListener('focus', handleUpdate);
    };
  }, [fetchAnalytics]);

  const selectedExam = analytics?.exam;

  return (
    <>
      <div className="bg-mesh"></div>

      <div className="main-wrap">
        <header className="institution-page-header" style={{ marginBottom: '24px' }}>
          <div>
            {examId ? (
              <>
                <h1 className="institution-page-title">
                  {selectedExam?.exam_name || 'Exam'}{' '}
                  <span className="institution-page-title-accent">Results</span>
                </h1>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '6px' }}>
                  {selectedExam?.subject && (
                    <span className="institution-exams-subject">
                      {selectedExam.subject}
                    </span>
                  )}
                  <p className="institution-page-sub" style={{ margin: 0 }}>
                    Student submissions and scores exclusively for this exam
                  </p>
                </div>
              </>
            ) : (
              <>
                <h1 className="institution-page-title">
                  Institution <span className="institution-page-title-accent">Analytics & Rankings</span>
                </h1>
                <p className="institution-page-sub">
                  Track student test participation, score averages, and class rank leaderboards
                </p>
              </>
            )}
          </div>
          <div className="institution-page-actions" style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
            {examId && (
              <Link
                to="/institution/exams"
                className="btn-institution-outline"
                style={{ textDecoration: 'none' }}
              >
                ← Back to Exams
              </Link>
            )}
            <button
              type="button"
              className="btn-institution-outline"
              onClick={() => fetchAnalytics()}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '14px', height: '14px' }}><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg>
              Refresh
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" style={{ background: 'rgba(220,38,38,0.1)', border: '1px solid var(--red)', borderRadius: '8px', padding: '12px 16px', marginBottom: '20px', color: 'var(--red-l)' }}>
            {error}
          </div>
        )}

        {!error && (
          <>
            {/* 1. Summary KPI Tiles */}
            <section className="kpi-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '24px' }}>
              <div className="kpi-tile" style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
                    {examId ? 'Students Completed' : 'Students in Institution'}
                  </span>
                  <StudentsIcon size={22} />
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 700, color: 'var(--text)' }}>
                  {analytics ? analytics.total_students : '—'}
                </div>
                <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                  {examId ? 'Submitted this exam' : 'Across your institution'}
                </span>
              </div>

              <div className="kpi-tile" style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>Total Submissions</span>
                  <ExamIcon size={22} />
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 700, color: 'var(--text)' }}>
                  {analytics ? analytics.total_submissions : '—'}
                </div>
                <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                  {examId ? 'Attempts for this exam' : 'Completed weekly exam attempts'}
                </span>
              </div>

              <div className="kpi-tile" style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '12px', padding: '20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                  <span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
                    {examId ? 'Exam Average' : 'Cohort Average'}
                  </span>
                  <ChartIcon size={22} />
                </div>
                <div style={{ fontSize: '2rem', fontWeight: 700, color: 'var(--color-primary, #C4511A)' }}>
                  {analytics ? `${analytics.average_score}%` : '—'}
                </div>
                <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                  {examId ? 'Average score for this exam' : 'Overall accuracy in weekly mocks'}
                </span>
              </div>
            </section>

            {/* 2. Student Leaderboard */}
            <div className="section-card">
              <div className="section-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div className="section-icon" style={{ background: 'linear-gradient(135deg, rgba(8,145,178,0.2), rgba(5,150,105,0.2))' }}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                  </div>
                  <div>
                    <h2>{examId ? 'Exam Student Results' : 'Student Performance Leaderboard'}</h2>
                    <p className="section-sub">
                      {examId && selectedExam
                        ? `Results for ${selectedExam.exam_name} (${selectedExam.subject})`
                        : 'Rankings based on test attempts and average percentage'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="section-body" style={{ padding: 0 }}>
                {loading ? (
                  <div style={{ textAlign: 'center', padding: '40px', color: 'var(--muted)' }}>
                    Calculating student performance...
                  </div>
                ) : !analytics || analytics.students.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '50px 20px', color: 'var(--muted)' }}>
                    <h3>{examId ? 'No Submissions Yet' : 'No Student Records Found'}</h3>
                    <p style={{ marginTop: '6px' }}>
                      {examId
                        ? 'No students have submitted this exam yet. Completed results will appear here automatically.'
                        : 'Students in your institution will automatically appear here once they complete their exams.'}
                    </p>
                  </div>
                ) : (
                  <div className="responsive-table-wrapper institution-analytics-table-wrapper">
                    <table className="institution-analytics-table">
                      <thead>
                        <tr>
                          <th scope="col" className="col-rank">Rank</th>
                          <th scope="col" className="col-student-name">Student Name</th>
                          <th scope="col" className="col-student-email">Email</th>
                          <th scope="col" className="col-attempts">Attempts</th>
                          <th scope="col" className="col-score">{examId ? 'Score' : 'Avg Score'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.students.map((stu, index) => {
                          const rank = index + 1;
                          const scoreLabel = examId && stu.marks_obtained !== undefined && stu.total_marks !== undefined
                            ? `${stu.average_score}% (${stu.marks_obtained}/${stu.total_marks})`
                            : `${stu.average_score}%`;

                          return (
                            <tr key={stu.student_id || index}>
                              <td className="col-rank">{rank}</td>
                              <td className="col-student-name">{stu.display_name}</td>
                              <td className="col-student-email">{stu.email}</td>
                              <td className="col-attempts">
                                {stu.total_attempts} {stu.total_attempts === 1 ? 'test' : 'tests'}
                              </td>
                              <td className="col-score">{scoreLabel}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
};

export default InstitutionAnalytics;
