import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { ExamIcon, ChartIcon, BooksIcon, StudentsIcon } from '../../components/icons';
import { extractStudentName, generateStudentId } from '../../utils/studentId';
import { flattenStudentExams, getStudentExamState } from '../../utils/studentExamAccess';

const EXAMS_REQUEST_TIMEOUT_MS = 30000;

const readNumber = (...values) => {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
};

const formatDate = (value) => {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
};

const Dashboard = () => {
  const {
    studentProfile,
    studentDashboardStats,
    dashboardStatsLoading,
    dashboardStatsError,
  } = useOutletContext();
  const [exams, setExams] = useState([]);
  const [examsLoading, setExamsLoading] = useState(true);
  const [examsError, setExamsError] = useState('');
  const studentName = studentProfile ? extractStudentName(studentProfile) : 'Unavailable';
  const studentId = studentProfile ? generateStudentId(studentProfile) : 'Unavailable';
  const institutionName = studentProfile?.institution_name ||
    studentProfile?.institution?.name ||
    (studentProfile ? 'Not linked' : 'Unavailable');

  const loadExams = useCallback(async () => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), EXAMS_REQUEST_TIMEOUT_MS);
    setExamsLoading(true);
    setExamsError('');
    try {
      const response = await fetch('/api/student/exams', {
        credentials: 'include',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('Unable to load your available exams.');
      const data = await response.json();
      setExams(flattenStudentExams(data).filter(Boolean));
    } catch (error) {
      setExamsError(error.name === 'AbortError'
        ? 'Loading exams timed out. Please try again.'
        : 'Unable to load your available exams. Please try again.');
      setExams([]);
    } finally {
      window.clearTimeout(timeoutId);
      setExamsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadExams();
    window.addEventListener('exam-submitted', loadExams);
    window.addEventListener('exam-completed', loadExams);
    return () => {
      window.removeEventListener('exam-submitted', loadExams);
      window.removeEventListener('exam-completed', loadExams);
    };
  }, [loadExams]);

  const history = useMemo(() => {
    const rows = studentDashboardStats?.examHistory ?? studentDashboardStats?.exam_history;
    return Array.isArray(rows) ? rows.filter(Boolean) : [];
  }, [studentDashboardStats]);
  const kpis = studentDashboardStats?.kpis || {};
  const scoreValues = history
    .map((attempt) => readNumber(attempt.score_pct, attempt.percentage))
    .filter((score) => score !== null);
  const averageScore = readNumber(
    kpis.avgScore,
    kpis.avg_score,
    scoreValues.length ? scoreValues.reduce((sum, score) => sum + score, 0) / scoreValues.length : null
  );
  const examsTaken = readNumber(
    kpis.examsTaken,
    kpis.exams_taken,
    kpis.submissions,
    studentDashboardStats ? history.length : null
  );
  const passRate = readNumber(kpis.passRate, kpis.pass_rate);
  const upcomingExams = exams.filter((exam) => getStudentExamState(exam) === 'upcoming');
  const availableExams = exams.filter((exam) => getStudentExamState(exam) === 'available');
  const recentActivity = [...history]
    .sort((first, second) => {
      const firstDate = Date.parse(first.submitted_at || first.completed_at || first.date || '');
      const secondDate = Date.parse(second.submitted_at || second.completed_at || second.date || '');
      return (Number.isFinite(secondDate) ? secondDate : 0) - (Number.isFinite(firstDate) ? firstDate : 0);
    })
    .slice(0, 5);

  const stats = [
    { label: 'Exams Taken', value: examsTaken ?? '—', Icon: ExamIcon },
    { label: 'Average Score', value: averageScore === null ? '—' : `${Math.round(averageScore)}%`, Icon: ChartIcon },
    { label: 'Pass Rate', value: passRate === null ? '—' : `${Math.round(passRate)}%`, Icon: StudentsIcon },
    {
      label: 'Available Exams',
      value: examsError ? 'Unavailable' : examsLoading ? 'Loading' : availableExams.length,
      Icon: BooksIcon,
    },
  ];

  return (
    <main className="main-wrap student-dashboard-page" style={{ maxWidth: '1440px', width: '100%', boxSizing: 'border-box', margin: '0 auto', padding: '28px 20px 60px' }}>
      <header className="dash-hero" style={{ marginBottom: '24px' }}>
        <div>
          <h1 className="dash-title">Welcome back, <span className="hero-gradient">{studentName}</span></h1>
          <p className="dash-sub">Your study overview and next steps.</p>
        </div>
        <Link to="/my-exams" className="btn-primary">Browse My Exams</Link>
      </header>

      <section className="section-card student-profile-summary" aria-labelledby="student-profile-heading" style={{ padding: '18px 22px', marginBottom: '24px' }}>
        <h2 id="student-profile-heading" style={{ margin: '0 0 14px', fontSize: '1rem' }}>Student Profile</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: '16px' }}>
          <div>
            <div className="section-sub">Student Name</div>
            <strong style={{ display: 'block', marginTop: '4px', fontSize: '1.05rem' }}>{studentName}</strong>
          </div>
          <div>
            <div className="section-sub">KCET Student ID</div>
            <strong style={{ display: 'block', marginTop: '4px', fontSize: '1.05rem', color: 'var(--color-primary)' }}>{studentId}</strong>
          </div>
          <div>
            <div className="section-sub">Institution</div>
            <strong style={{ display: 'block', marginTop: '4px', fontSize: '1.05rem' }}>{institutionName}</strong>
          </div>
        </div>
      </section>

      {dashboardStatsError && !studentDashboardStats && (
        <p role="alert" className="error-message">{dashboardStatsError}</p>
      )}

      <section aria-label="Student summary" className="kpi-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '14px', marginBottom: '24px' }}>
        {stats.map(({ label, value, Icon }) => (
          <article className="kpi-tile" key={label}>
            <span className="kpi-tile-icon orange" aria-hidden="true"><Icon size={19} /></span>
            <div className="kpi-tile-body">
              <div className="kpi-tile-val">{dashboardStatsLoading && label !== 'Available Exams' ? '…' : value}</div>
              <div className="kpi-tile-label">{label}</div>
            </div>
          </article>
        ))}
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: '20px', alignItems: 'start' }}>
        <section className="section-card" aria-labelledby="upcoming-exams-heading" style={{ padding: '22px' }}>
          <div className="section-card-header">
            <div>
              <h2 id="upcoming-exams-heading">Upcoming Exams</h2>
              <p className="section-sub">Scheduled exams available to your account</p>
            </div>
            <Link to="/my-exams" className="btn-outline small">All exams</Link>
          </div>
          {examsLoading ? (
            <p role="status">Loading exams…</p>
          ) : examsError ? (
            <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', marginTop: '14px' }}>
              <p style={{ margin: 0 }}>{examsError}</p>
              <button type="button" className="btn-outline small" onClick={loadExams} disabled={examsLoading}>
                Retry
              </button>
            </div>
          ) : upcomingExams.length ? (
            <ul style={{ listStyle: 'none', margin: '14px 0 0', padding: 0, display: 'grid', gap: '12px' }}>
              {upcomingExams.slice(0, 5).map((exam) => (
                <li key={exam.exam_id || exam.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', paddingBottom: '10px', borderBottom: '1px solid var(--border)' }}>
                  <div>
                    <strong>{exam.exam_name || exam.subject || 'Exam'}</strong>
                    <span style={{ display: 'block', marginTop: '3px', color: 'var(--muted)', fontSize: '0.82rem' }}>{exam.subject || 'Subject unavailable'}</span>
                  </div>
                  <time style={{ color: 'var(--muted)', fontSize: '0.78rem', textAlign: 'right' }}>{formatDate(exam.scheduled_start)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" style={{ color: 'var(--muted)' }}>No upcoming exams are scheduled.</p>
          )}
          {availableExams.length > 0 && (
            <p style={{ margin: '14px 0 0', color: 'var(--color-primary)', fontWeight: 700, fontSize: '0.88rem' }}>
              {availableExams.length} exam{availableExams.length === 1 ? '' : 's'} available to start now.
            </p>
          )}
        </section>

        <section className="section-card" aria-labelledby="recent-activity-heading" style={{ padding: '22px' }}>
          <div className="section-card-header">
            <div>
              <h2 id="recent-activity-heading">Recent Activity</h2>
              <p className="section-sub">Your latest recorded exam attempts</p>
            </div>
            <Link to="/performance" className="btn-outline small">Performance</Link>
          </div>
          {dashboardStatsLoading && !studentDashboardStats ? (
            <p role="status">Loading recent activity…</p>
          ) : recentActivity.length ? (
            <ul style={{ listStyle: 'none', margin: '14px 0 0', padding: 0, display: 'grid', gap: '12px' }}>
              {recentActivity.map((attempt, index) => (
                <li key={attempt.id || attempt.submission_id || `${attempt.exam_name || 'exam'}-${index}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', paddingBottom: '10px', borderBottom: '1px solid var(--border)' }}>
                  <div>
                    <strong>{attempt.exam_name || attempt.subject || 'Exam attempt'}</strong>
                    <span style={{ display: 'block', marginTop: '3px', color: 'var(--muted)', fontSize: '0.82rem' }}>
                      {attempt.score_pct ?? attempt.percentage ?? '—'}
                      {attempt.score_pct != null || attempt.percentage != null ? '%' : ''}
                    </span>
                  </div>
                  <time style={{ color: 'var(--muted)', fontSize: '0.78rem', textAlign: 'right' }}>{formatDate(attempt.submitted_at || attempt.completed_at || attempt.date)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ color: 'var(--muted)' }}>No completed exam activity has been recorded yet.</p>
          )}
        </section>
      </div>

      <nav className="section-card student-dashboard-quick-links" aria-label="Student quick links" style={{ padding: '22px', marginTop: '20px' }}>
        <h2>Quick Links</h2>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '12px' }}>
          <Link to="/my-exams" className="btn-outline">My Exams</Link>
          <Link to="/performance" className="btn-outline">Performance</Link>
          <Link to="/syllabus" className="btn-outline">Syllabus</Link>
          <Link to="/profile" className="btn-outline">Profile</Link>
        </div>
      </nav>
    </main>
  );
};

export default Dashboard;
