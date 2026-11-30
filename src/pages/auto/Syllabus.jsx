import React, { useState, useEffect, useMemo } from 'react';
import {
  PhysicsIcon,
  ChemistryIcon,
  MathematicsIcon,
  BiologyIcon,
  BooksIcon,
  SearchIcon
} from '../../components/icons';

const SUBJECT_CONFIG = {
  Physics: {
    name: 'Physics',
    icon: PhysicsIcon,
    color: '#15151D',
    bgBadge: 'rgba(21, 21, 29, 0.08)',
    borderBadge: 'rgba(21, 21, 29, 0.24)',
    gradient: 'linear-gradient(135deg, #15151D, #2D4C73)'
  },
  Chemistry: {
    name: 'Chemistry',
    icon: ChemistryIcon,
    color: '#34d399',
    bgBadge: 'rgba(52, 211, 153, 0.12)',
    borderBadge: 'rgba(52, 211, 153, 0.3)',
    gradient: 'linear-gradient(135deg, #059669, #0d9488)'
  },
  Mathematics: {
    name: 'Mathematics',
    icon: MathematicsIcon,
    color: '#C4511A',
    bgBadge: 'rgba(196, 81, 26, 0.12)',
    borderBadge: 'rgba(196, 81, 26, 0.3)',
    gradient: 'linear-gradient(135deg, #C4511A, #8F340A)'
  },
  Biology: {
    name: 'Biology',
    icon: BiologyIcon,
    color: '#fbbf24',
    bgBadge: 'rgba(251, 191, 36, 0.12)',
    borderBadge: 'rgba(251, 191, 36, 0.3)',
    gradient: 'linear-gradient(135deg, #d97706, #b45309)'
  }
};

const SYLLABUS_PROGRESS_KEY = 'vyasaprep_syllabus_completed_chapters';
const chapterProgressKey = (subject, pucYear, chapter) => (
  `${String(subject || '').trim().toLowerCase()}:${String(pucYear || '').trim().toLowerCase()}:${chapter.id || `${chapter.chapter_number}:${chapter.chapter_name || ''}`}`
);

const Syllabus = () => {
  const [syllabusSubjects, setSyllabusSubjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [completedChapters, setCompletedChapters] = useState([]);
  const [progressLoaded, setProgressLoaded] = useState(false);
  const [progressError, setProgressError] = useState('');
  const [activeSubject, setActiveSubject] = useState('Physics');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPuc, setSelectedPuc] = useState('ALL');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SYLLABUS_PROGRESS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.every((key) => typeof key === 'string')) {
          setCompletedChapters(parsed);
        }
      }
    } catch {
      setProgressError('Syllabus progress could not be read from this browser.');
    } finally {
      setProgressLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!progressLoaded) return;
    try {
      window.localStorage.setItem(SYLLABUS_PROGRESS_KEY, JSON.stringify(completedChapters));
    } catch {
      setProgressError('Syllabus progress could not be saved in this browser.');
    }
  }, [completedChapters, progressLoaded]);

  useEffect(() => {
    const fetchSyllabus = async () => {
      setLoading(true);
      setError('');
      try {
        let res = await fetch('/api/syllabus', { credentials: 'include' });
        if (!res.ok) {
          res = await fetch('/api/admin/syllabus', { credentials: 'include' });
        }
        const data = await res.json();
        if (data && data.subjects) {
          setSyllabusSubjects(data.subjects);
        } else {
          setError('Unable to parse syllabus data.');
        }
      } catch (err) {
        setError('Failed to connect to the syllabus API.');
      } finally {
        setLoading(false);
      }
    };

    fetchSyllabus();
  }, []);

  // Compute total counts
  const summaryStats = useMemo(() => {
    let total = 0;
    let completed = 0;
    const perSubject = {};
    syllabusSubjects.forEach(s => {
      let p1 = 0;
      let p2 = 0;
      (s.puc_years || []).forEach(p => {
        (p.chapters || []).forEach((chapter) => {
          total += 1;
          if (completedChapters.includes(chapterProgressKey(s.subject, p.puc_year, chapter))) {
            completed += 1;
          }
        });
        if (p.puc_year === '1st PUC') p1 += (p.chapters?.length || 0);
        if (p.puc_year === '2nd PUC') p2 += (p.chapters?.length || 0);
      });
      perSubject[s.subject] = { p1, p2, total: p1 + p2 };
    });
    return { total, completed, percentage: total ? Math.round((completed / total) * 100) : 0, perSubject };
  }, [completedChapters, syllabusSubjects]);

  // Current active subject data
  const currentSubjectData = useMemo(() => {
    return syllabusSubjects.find(s => s.subject.toLowerCase() === activeSubject.toLowerCase());
  }, [syllabusSubjects, activeSubject]);

  // Filtered chapters for current subject
  const filteredPucYears = useMemo(() => {
    if (!currentSubjectData || !currentSubjectData.puc_years) return [];
    
    return currentSubjectData.puc_years
      .filter(puc => selectedPuc === 'ALL' || puc.puc_year === selectedPuc)
      .map(puc => {
        const matchingChapters = (puc.chapters || []).filter(ch => {
          if (!searchQuery.trim()) return true;
          const q = searchQuery.toLowerCase();
          return (
            (ch.chapter_name && ch.chapter_name.toLowerCase().includes(q)) ||
            (ch.description && ch.description.toLowerCase().includes(q)) ||
            String(ch.chapter_number).includes(q)
          );
        });
        return {
          ...puc,
          chapters: matchingChapters,
          matchCount: matchingChapters.length
        };
      });
  }, [currentSubjectData, selectedPuc, searchQuery]);

  const activeConfig = SUBJECT_CONFIG[activeSubject] || SUBJECT_CONFIG.Physics;

  return (
    <>
      <div className="bg-mesh"></div>

      <main className="main-wrap" style={{ maxWidth: '1440px', width: '100%', boxSizing: 'border-box', margin: '0 auto', padding: '32px 20px 80px' }}>
        {/* Hero */}
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 12px', borderRadius: '20px', background: 'rgba(196, 81, 26, 0.12)', color: 'var(--color-primary, #C4511A)', fontSize: '0.82rem', fontWeight: 700, marginBottom: '10px' }}>
            <BooksIcon size={16} /> Karnataka Pre-University Course
          </div>
          <h1 style={{ fontSize: '2.2rem', fontWeight: 800, margin: '0 0 8px 0', letterSpacing: '-0.5px' }}>
            KCET Official <span style={{ color: 'var(--color-primary)' }}>Syllabus</span>
          </h1>
          <p style={{ color: 'var(--muted)', fontSize: '0.95rem', margin: 0 }}>
            Karnataka PUC 1st &amp; 2nd Year — All 4 subjects aligned with KEA / DPUE Karnataka
          </p>
        </div>

        {/* Summary bar */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: '12px',
          marginBottom: '28px'
        }}>
          <div style={{ background: 'var(--s1)', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px', textAlign: 'center', boxShadow: 'var(--shadow)' }}>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text)' }}>
              {loading ? '…' : summaryStats.total}
            </div>
            <div style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--muted)', marginTop: '2px' }}>Total Chapters</div>
          </div>

          {Object.keys(SUBJECT_CONFIG).map(subjKey => {
            const cfg = SUBJECT_CONFIG[subjKey];
            const stat = summaryStats.perSubject[subjKey] || { p1: '?', p2: '?' };
            const isSelected = activeSubject === subjKey;

            return (
              <div
                key={subjKey}
                onClick={() => setActiveSubject(subjKey)}
                style={{
                  background: isSelected ? cfg.bgBadge : 'var(--s1)',
                  border: isSelected ? `1.5px solid ${cfg.color}` : '1px solid var(--border)',
                  borderRadius: '14px',
                  padding: '16px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  boxShadow: 'var(--shadow)',
                  transition: 'all 0.2s ease'
                }}
              >
                <div style={{ fontSize: '1.4rem', fontWeight: 800, color: cfg.color }}>
                  {stat.p1}+{stat.p2}
                </div>
                <div style={{ fontSize: '0.74rem', fontWeight: 600, color: isSelected ? cfg.color : 'var(--muted)', marginTop: '2px' }}>
                  <cfg.icon size={14} style={{ display: 'inline-block', marginRight: '4px', verticalAlign: 'middle', color: cfg.color }} />
                  {subjKey}
                </div>
              </div>
            );
          })}
        </div>

        <section aria-label="Syllabus completion progress" style={{ background: 'var(--s1)', border: '1px solid var(--border)', borderRadius: '14px', padding: '16px 18px', marginBottom: '24px', boxShadow: 'var(--shadow)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px' }}>
            <strong style={{ color: 'var(--text)' }}>Your syllabus progress</strong>
            <span style={{ color: 'var(--muted)', fontSize: '0.86rem' }}>
              {loading ? 'Loading syllabus…' : `${summaryStats.completed} of ${summaryStats.total} chapters completed (${summaryStats.percentage}%)`}
            </span>
          </div>
          <div role="progressbar" aria-label="Syllabus completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow={summaryStats.percentage} style={{ height: '9px', overflow: 'hidden', borderRadius: '99px', background: 'var(--s2)' }}>
            <div style={{ width: `${summaryStats.percentage}%`, height: '100%', background: 'var(--color-primary, #C4511A)', transition: 'width 0.2s ease' }} />
          </div>
          <p style={{ margin: '8px 0 0', color: 'var(--muted)', fontSize: '0.76rem' }}>
            Completion marks are saved in this browser and are not synced to your account.
          </p>
          {progressError && <p role="alert" style={{ margin: '8px 0 0', color: 'var(--red)', fontSize: '0.8rem' }}>{progressError}</p>}
        </section>

        {/* Controls: Subject Tabs, PUC toggle, Search */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px',
          marginBottom: '26px',
          background: 'var(--s1)',
          padding: '14px 18px',
          borderRadius: '14px',
          border: '1px solid var(--border)',
          boxShadow: 'var(--shadow)'
        }}>
          {/* Subject Tabs */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {Object.keys(SUBJECT_CONFIG).map(subj => {
              const cfg = SUBJECT_CONFIG[subj];
              const isActive = activeSubject === subj;
              return (
                <button
                  key={subj}
                  type="button"
                  onClick={() => { setActiveSubject(subj); setSelectedPuc('ALL'); }}
                  style={{
                    padding: '8px 18px',
                    borderRadius: '10px',
                    border: isActive ? 'none' : '1px solid var(--border)',
                    background: isActive ? cfg.gradient : 'var(--s2)',
                    color: isActive ? '#ffffff' : 'var(--muted)',
                    fontWeight: isActive ? 700 : 500,
                    fontSize: '0.88rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: isActive ? '0 4px 12px rgba(0,0,0,0.15)' : 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <cfg.icon size={16} style={{ color: 'inherit' }} />
                  <span>{subj}</span>
                </button>
              );
            })}
          </div>

          {/* Search & PUC Filter */}
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '4px', background: 'var(--s2)', padding: '3px', borderRadius: '8px', border: '1px solid var(--border)' }}>
              {['ALL', '1st PUC', '2nd PUC'].map(puc => (
                <button
                  key={puc}
                  type="button"
                  onClick={() => setSelectedPuc(puc)}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    border: 'none',
                    background: selectedPuc === puc ? 'var(--color-primary, #C4511A)' : 'transparent',
                    color: selectedPuc === puc ? '#fff' : 'var(--muted)',
                    fontSize: '0.78rem',
                    fontWeight: selectedPuc === puc ? 700 : 500,
                    cursor: 'pointer'
                  }}
                >
                  {puc === 'ALL' ? 'Both PUC' : puc}
                </button>
              ))}
            </div>

            <input
              type="text"
              placeholder={`Search ${activeSubject} chapters...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                padding: '7px 14px',
                borderRadius: '8px',
                fontSize: '0.85rem',
                background: 'var(--s2)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
                minWidth: '220px'
              }}
            />
          </div>
        </div>

        {/* Content Area */}
        <div id="syllabusContent">
          {loading && (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--muted)' }}>
              <div style={{ fontSize: '2rem', marginBottom: '10px' }}>⏳</div>
              <div style={{ fontWeight: 600 }}>Loading official syllabus...</div>
            </div>
          )}

          {error && !loading && (
            <div style={{ padding: '16px 20px', background: 'rgba(239,68,68,0.1)', border: '1px solid var(--red)', borderRadius: '12px', color: 'var(--red)', textAlign: 'center' }}>
              <p style={{ fontWeight: 600, margin: 0 }}>Warning  {error}</p>
              <button
                type="button"
                className="btn-outline small"
                style={{ marginTop: '12px' }}
                onClick={() => window.location.reload()}
              >
                Retry Loading
              </button>
            </div>
          )}

          {!loading && !error && filteredPucYears.length === 0 && (
            <div style={{
              background: 'var(--s1)',
              border: '1px solid var(--border)',
              borderRadius: '16px',
              padding: '50px 20px',
              textAlign: 'center',
              color: 'var(--muted)'
            }}>
              <div style={{ marginBottom: '8px', color: 'var(--color-primary)' }}><SearchIcon size={32} /></div>
              <div style={{ fontWeight: 600, fontSize: '1rem', color: 'var(--text)' }}>No chapters found</div>
              <p style={{ fontSize: '0.86rem', marginTop: '4px' }}>No chapters match your search query "{searchQuery}".</p>
              <button
                type="button"
                className="btn-outline small"
                style={{ marginTop: '10px' }}
                onClick={() => { setSearchQuery(''); setSelectedPuc('ALL'); }}
              >
                Clear Filters
              </button>
            </div>
          )}

          {!loading && !error && filteredPucYears.length > 0 && (
            <div style={{
              display: 'grid',
              gridTemplateColumns: filteredPucYears.length === 1 ? '1fr' : 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))',
              gap: '24px',
              alignItems: 'start'
            }}>
              {filteredPucYears.map(puc => {
                const is1stPuc = puc.puc_year === '1st PUC';
                const pucBadgeColor = is1stPuc
                  ? { bg: 'rgba(37, 99, 235, 0.15)', text: '#60a5fa', border: 'rgba(37, 99, 235, 0.3)' }
                  : { bg: 'rgba(196, 81, 26, 0.15)', text: '#C4511A', border: 'rgba(196, 81, 26, 0.3)' };

                return (
                  <div
                    key={puc.puc_year}
                    style={{
                      background: 'var(--s1)',
                      border: '1px solid var(--border)',
                      borderRadius: '16px',
                      padding: '20px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                      boxShadow: 'var(--shadow)'
                    }}
                  >
                    {/* Header */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '12px', borderBottom: '1px solid var(--border)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{
                          padding: '4px 10px',
                          borderRadius: '6px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          background: pucBadgeColor.bg,
                          color: pucBadgeColor.text,
                          border: `1px solid ${pucBadgeColor.border}`
                        }}>
                          {puc.puc_year}
                        </span>
                        <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text)' }}>
                          {activeSubject} Syllabus
                        </span>
                      </div>
                      <span style={{ fontSize: '0.8rem', color: 'var(--muted)', fontWeight: 600 }}>
                        {puc.chapters.length} Chapters
                      </span>
                    </div>

                    {/* Chapters List */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {puc.chapters.map(ch => {
                        const progressKey = chapterProgressKey(activeSubject, puc.puc_year, ch);
                        const isCompleted = completedChapters.includes(progressKey);
                        return (
                        <div
                          key={progressKey}
                          style={{
                            background: 'var(--s2)',
                            border: '1px solid var(--border)',
                            borderRadius: '10px',
                            padding: '12px 14px',
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '12px',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          {/* Chapter Number Badge */}
                          <div style={{
                            minWidth: '32px',
                            height: '32px',
                            borderRadius: '8px',
                            background: activeConfig.bgBadge,
                            border: `1px solid ${activeConfig.borderBadge}`,
                            color: activeConfig.color,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.8rem',
                            fontWeight: 800,
                            flexShrink: 0
                          }}>
                            {ch.chapter_number}
                          </div>

                          {/* Chapter Content */}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text)', lineHeight: 1.35 }}>
                              {ch.chapter_name}
                            </div>
                            {ch.description && (
                              <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: '4px', lineHeight: 1.45 }}>
                                {ch.description}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            aria-pressed={isCompleted}
                            aria-label={`${isCompleted ? 'Mark incomplete' : 'Mark complete'}: ${ch.chapter_name}`}
                            onClick={() => setCompletedChapters((current) => (
                              isCompleted
                                ? current.filter((key) => key !== progressKey)
                                : [...current, progressKey]
                            ))}
                            style={{ flexShrink: 0, border: '1px solid var(--border)', borderRadius: '8px', padding: '6px 9px', color: isCompleted ? '#047857' : 'var(--muted)', background: isCompleted ? 'rgba(16, 185, 129, 0.1)' : 'var(--s1)', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700 }}
                          >
                            {isCompleted ? 'Completed' : 'Mark complete'}
                          </button>
                        </div>
                      );})}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </>
  );
};

export default Syllabus;
