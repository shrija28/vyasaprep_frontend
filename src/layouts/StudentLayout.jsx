import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import BrandLogo from '../components/BrandLogo';
import { AuthContext } from '../contexts/AuthContext';
import { extractStudentName } from '../utils/studentId';
import { isInstitutionLinkedStudent } from '../utils/studentExamAccess';
import {
  DashboardIcon,
  ExamIcon,
  ChartIcon,
  SyllabusIcon,
  LockIcon,
  StudentsIcon,
} from '../components/icons';

const institutionStudentLinks = [
  { to: '/dashboard', label: 'Dashboard', icon: <DashboardIcon size={18} />, end: true },
  { to: '/my-exams', label: 'My Exams', icon: <ExamIcon size={18} />, end: true },
  { to: '/performance', label: 'Performance', icon: <ChartIcon size={18} />, end: true },
  { to: '/syllabus', label: 'Syllabus', icon: <SyllabusIcon size={18} />, end: true },
  { to: '/profile', label: 'Profile', icon: <StudentsIcon size={18} />, end: true },
];

const directStudentLinks = [
  { to: '/dashboard', label: 'Dashboard', icon: <DashboardIcon size={18} />, end: true },
  { to: '/my-exams', label: 'My Exams', icon: <ExamIcon size={18} />, end: true },
  { to: '/performance', label: 'Performance', icon: <ChartIcon size={18} />, end: true },
  { to: '/syllabus', label: 'Syllabus', icon: <SyllabusIcon size={18} />, end: true },
  { to: '/profile', label: 'Profile', icon: <StudentsIcon size={18} />, end: true },
];

const hasInstitutionLink = (profile) => isInstitutionLinkedStudent(profile);

const StudentLayout = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useContext(AuthContext);
  const isInstitutionStudentRoute = location.pathname.startsWith('/student-institution-') || location.pathname.startsWith('/student/institution');
  const [studentProfile, setStudentProfile] = useState(null);
  const [studentDashboardStats, setStudentDashboardStats] = useState(null);
  const [dashboardStatsLoading, setDashboardStatsLoading] = useState(true);
  const [dashboardStatsError, setDashboardStatsError] = useState('');
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const menuRef = useRef(null);

  const refreshStudentDashboardStats = useCallback(async () => {
    setDashboardStatsLoading(true);
    try {
      const response = await fetch('/api/student/dashboard-stats', { credentials: 'include' });
      if (!response.ok) throw new Error('Unable to load student dashboard information.');
      const data = await response.json();
      if (!data || typeof data !== 'object') {
        throw new Error('The student dashboard response was invalid.');
      }
      setStudentDashboardStats(data);
      setDashboardStatsError('');
      return data;
    } catch (error) {
      setDashboardStatsError(error.message || 'Unable to load student dashboard information.');
      return null;
    } finally {
      setDashboardStatsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setStudentProfile(user || null);
    setProfileLoading(false);
    setProfileError('');

    if (!user) return () => { active = false; };

    const enrichProfile = async () => {
      const dashboardData = await refreshStudentDashboardStats();
      if (!active) return;
      const studentDetails = dashboardData?.student;
      if (!studentDetails || typeof studentDetails !== 'object') return;

      const authStudentId = String(user.kcet_student_id || user.student_id || user.sub || '').trim().toLowerCase();
      const detailsStudentId = String(studentDetails.kcet_student_id || studentDetails.student_id || '').trim().toLowerCase();
      if (authStudentId && detailsStudentId && authStudentId !== detailsStudentId) return;

      setStudentProfile({
        ...studentDetails,
        ...user,
        email: user.email || user.user_email || user.user?.email || user.student?.email || studentDetails.email || '',
        institution_name: user.institution_name || studentDetails.institution_name || '',
      });
    };
    void enrichProfile();

    return () => {
      active = false;
    };
  }, [user, refreshStudentDashboardStats]);

  useEffect(() => {
    const refreshStats = () => {
      void refreshStudentDashboardStats();
    };
    window.addEventListener('exam-submitted', refreshStats);
    window.addEventListener('exam-completed', refreshStats);
    window.addEventListener('focus', refreshStats);
    return () => {
      window.removeEventListener('exam-submitted', refreshStats);
      window.removeEventListener('exam-completed', refreshStats);
      window.removeEventListener('focus', refreshStats);
    };
  }, [refreshStudentDashboardStats]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const isExamShellRoute = location.pathname === '/exam' && Boolean(new URLSearchParams(location.search).get('set'));
  const currentStudent = studentProfile || user || null;
  const isInstitutionStudent = isInstitutionStudentRoute || hasInstitutionLink(currentStudent);
  const studentName = extractStudentName(currentStudent);
  const studentEmail = currentStudent?.email || currentStudent?.user?.email || currentStudent?.user_email || currentStudent?.student?.email || 'Email not available';
  const studentInitials = studentName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'ST';
  const studentLinks = isInstitutionStudent ? institutionStudentLinks : directStudentLinks;
  const profileMenu = (
    <div ref={menuRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className="student-user-badge"
        style={styles.profileButton}
        aria-label={`Open profile menu for ${studentName}`}
        onClick={() => setProfileMenuOpen((value) => !value)}
      >
        <span style={styles.avatar}>{studentInitials}</span>
        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.2 }}>
          <span className="student-user-meta" style={styles.userMeta}>{studentName}</span>
          <span className="student-user-role" style={styles.userRole}>{studentEmail === 'Email not available' ? 'Student' : studentEmail}</span>
        </span>
      </button>

      {profileMenuOpen && (
        <div style={styles.profileMenu} role="menu" aria-label="Student profile menu">
          <div style={styles.profileMenuHeader}>
            <div style={styles.avatarLarge}>{studentInitials}</div>
            <div>
              <div style={styles.profileMenuName}>{studentName}</div>
              {studentEmail !== 'Email not available' && (
                <div style={styles.profileMenuEmail}>{studentEmail}</div>
              )}
            </div>
          </div>
          <button type="button" style={styles.menuItem} onClick={() => { setProfileMenuOpen(false); navigate('/profile'); }}>
            <StudentsIcon size={16} />
            <span>Profile</span>
          </button>
          <button type="button" style={styles.menuItemDanger} onClick={handleLogout}>
            <LockIcon size={16} />
            <span>Logout</span>
          </button>
        </div>
      )}
    </div>
  );

  async function handleLogout() {
    setProfileMenuOpen(false);
    try {
      await logout();
    } catch (error) {
      console.warn('Logout failed in student layout:', error);
    }
    navigate('/login', { replace: true });
  }

  if (isExamShellRoute) {
    return (
      <div className="student-layout exam-shell-layout" style={styles.examShellPage}>
        <Outlet context={{
          studentProfile: currentStudent,
          profileAuthenticated: Boolean(studentProfile?.authenticated || user),
          profileLoading,
          profileError,
          studentDashboardStats,
          dashboardStatsLoading,
          dashboardStatsError,
          refreshStudentDashboardStats,
        }} />
      </div>
    );
  }

  return (
    <div className="student-layout" style={styles.pageShell}>
      <div className="bg-mesh"></div>
      <Sidebar
        title=""
        role="Student"
        logo={<BrandLogo size="sm" className="student-sidebar-brand-logo" />}
        items={studentLinks}
        variant="student"
      />
      <div className="student-main-area" style={styles.mainArea}>
        <header className="student-page-header" aria-label="Student account">
          {profileMenu}
        </header>
        <main className="student-content-area" style={styles.contentArea}>
          <Outlet context={{
            studentProfile: currentStudent,
            profileAuthenticated: Boolean(studentProfile?.authenticated || user),
            profileLoading,
            profileError,
            studentDashboardStats,
            dashboardStatsLoading,
            dashboardStatsError,
            refreshStudentDashboardStats,
          }} />
        </main>
      </div>
    </div>
  );
};

const styles = {
  pageShell: {
    position: 'relative',
    minHeight: '100vh',
    background: 'var(--color-background)',
    display: 'flex',
  },
  mainArea: {
    width: '100%',
    minWidth: 0,
    minHeight: '100vh',
    padding: '0 2rem 2rem',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
  },
  topbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '1rem',
    padding: '0.5rem 0 1.5rem',
  },
  searchBox: {
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: '999px',
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    padding: '0.9rem 1.2rem',
    flex: 1,
    maxWidth: '760px',
    color: 'var(--color-text-secondary)',
    fontSize: '0.96rem',
  },
  searchShortcut: {
    marginLeft: 'auto',
    border: '1px solid var(--color-border)',
    borderRadius: '0.4rem',
    padding: '0.2rem 0.4rem',
    color: 'var(--color-text-secondary)',
    fontSize: '0.72rem',
  },
  userArea: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
  },
  iconButton: {
    border: '1px solid var(--color-border)',
    background: 'var(--color-surface)',
    borderRadius: '0.8rem',
    width: '2.5rem',
    height: '2.5rem',
    cursor: 'pointer',
    fontSize: '1.15rem',
  },
  userBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.7rem',
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: '999px',
    padding: '0.4rem 0.8rem 0.4rem 0.45rem',
  },
  profileButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.7rem',
    background: '#FFFFFF',
    border: '1px solid rgba(21, 21, 29, 0.12)',
    borderRadius: '999px',
    padding: '0.45rem 0.9rem 0.45rem 0.45rem',
    color: 'inherit',
    textDecoration: 'none',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
  },
  profileMenu: {
    position: 'absolute',
    top: 'calc(100% + 0.75rem)',
    right: 0,
    minWidth: '220px',
    background: 'var(--color-surface)',
    border: '1px solid var(--color-border)',
    borderRadius: '14px',
    boxShadow: '0 18px 40px rgba(21, 21, 29, 0.14)',
    padding: '0.75rem',
    zIndex: 20,
  },
  profileMenuHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.7rem',
    padding: '0.35rem 0.25rem 0.75rem',
    borderBottom: '1px solid var(--color-border)',
    marginBottom: '0.35rem',
  },
  avatarLarge: {
    width: '2.4rem',
    height: '2.4rem',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '50%',
    background: 'var(--color-soft-orange)',
    color: 'var(--color-text-primary)',
    fontWeight: 800,
    fontSize: '0.76rem',
  },
  profileMenuName: {
    fontSize: '0.82rem',
    fontWeight: 700,
    color: 'var(--color-text-primary)',
    lineHeight: 1.2,
  },
  profileMenuEmail: {
    fontSize: '0.72rem',
    color: 'var(--color-text-secondary)',
    lineHeight: 1.3,
    wordBreak: 'break-word',
  },
  menuItem: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    border: 'none',
    background: 'transparent',
    color: 'var(--color-text-primary)',
    padding: '0.7rem 0.5rem',
    borderRadius: '10px',
    fontSize: '0.9rem',
    fontWeight: 600,
    cursor: 'pointer',
    textAlign: 'left',
  },
  menuItemDanger: {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    border: 'none',
    background: 'var(--color-error-light)',
    color: 'var(--color-error-dark)',
    padding: '0.7rem 0.5rem',
    borderRadius: '10px',
    fontSize: '0.9rem',
    fontWeight: 700,
    cursor: 'pointer',
    textAlign: 'left',
  },
  avatar: {
    width: '2.1rem',
    height: '2.1rem',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '50%',
    background: 'var(--color-soft-orange)',
    color: 'var(--color-text-primary)',
    fontWeight: 700,
    fontSize: '0.72rem',
  },
  userMeta: {
    fontSize: '0.68rem',
    fontWeight: 700,
    color: 'var(--color-text-primary)',
  },
  userRole: {
    color: 'var(--color-text-secondary)',
    fontSize: '0.7rem',
  },
  contentArea: {
    borderRadius: '1.6rem',
    background: 'transparent',
    minWidth: 0,
    flex: '1 1 auto',
  },
  examShellPage: {
    minHeight: '100vh',
    background: 'var(--color-background)',
  },
};

export default StudentLayout;
