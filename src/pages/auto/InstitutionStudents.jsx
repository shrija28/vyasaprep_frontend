import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Skeleton } from '../../components';
import { generateStudentId } from '../../utils/studentId';

const InstitutionStudents = () => {
  const [batches, setBatches] = useState([]);
  const [students, setStudents] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Modals
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [newBatchName, setNewBatchName] = useState('');
  const [newBatchDesc, setNewBatchDesc] = useState('');
  const [creatingBatch, setCreatingBatch] = useState(false);

  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteBatchId, setInviteBatchId] = useState('');
  const [generatingInvite, setGeneratingInvite] = useState(false);
  const [generatedInvite, setGeneratedInvite] = useState(null);
  const [copyFeedback, setCopyFeedback] = useState({});
  const [removingStudentId, setRemovingStudentId] = useState(null);
  const [studentToRemove, setStudentToRemove] = useState(null);
  const [removeDialogError, setRemoveDialogError] = useState('');
  const copyLocksRef = useRef(new Set());
  const copyTimeoutsRef = useRef(new Map());

  const getStudentRecordId = (student) => (
    student?.user_id ?? student?.id ?? student?.student_id ?? student?.sub ?? ''
  );

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      // 1. Fetch Batches
      const batchRes = await fetch('/api/institution/batches', { credentials: 'include' });
      if (batchRes.ok) {
        const bData = await batchRes.json();
        setBatches(bData.batches || []);
      }

      // 2. Fetch Students
      const stuRes = await fetch('/api/institution/students', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (stuRes.ok) {
        const sData = await stuRes.json();
        setStudents(sData.students || []);
      }

      // 3. Fetch Invitations
      const invRes = await fetch('/api/institution/invitations', { credentials: 'include' });
      if (invRes.ok) {
        const iData = await invRes.json();
        setInvitations(iData.invitations || []);
      }
    } catch (err) {
      setError('Unable to load institution data. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    const copyLocks = copyLocksRef.current;
    const copyTimeouts = copyTimeoutsRef.current;
    return () => {
      copyTimeouts.forEach((timeout) => window.clearTimeout(timeout));
      copyTimeouts.clear();
      copyLocks.clear();
    };
  }, []);

  const handleCreateBatch = async (e) => {
    e.preventDefault();
    if (!newBatchName.trim()) return;
    setCreatingBatch(true);
    setError('');
    try {
      const res = await fetch('/api/institution/batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: newBatchName.trim(), description: newBatchDesc.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        setSuccessMsg(`Batch "${data.name}" created successfully!`);
        setShowBatchModal(false);
        setNewBatchName('');
        setNewBatchDesc('');
        fetchData();
      } else {
        setError(data.message || 'Failed to create batch');
      }
    } catch {
      setError('Network error creating batch');
    } finally {
      setCreatingBatch(false);
    }
  };

  const handleDeleteBatch = async (batchId, batchName) => {
    if (!window.confirm(`Are you sure you want to delete "${batchName}"? Students in this batch will be unassigned.`)) return;
    try {
      const res = await fetch(`/api/institution/batches/${batchId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setSuccessMsg(`Batch "${batchName}" deleted.`);
        fetchData();
      } else {
        const data = await res.json();
        setError(data.message || 'Failed to delete batch');
      }
    } catch {
      setError('Network error deleting batch');
    }
  };

  const requestRemoveStudent = (student, studentIdDisplay) => {
    setRemoveDialogError('');
    setStudentToRemove({
      student,
      studentIdDisplay: studentIdDisplay || (student?.kcet_student_id ? String(student.kcet_student_id).trim() : generateStudentId(student)),
    });
  };

  const handleCancelRemoveStudent = () => {
    if (removingStudentId) return;
    setStudentToRemove(null);
    setRemoveDialogError('');
  };

  const handleConfirmRemoveStudent = async () => {
    if (!studentToRemove?.student) return;
    const targetStudent = studentToRemove.student;
    const studentId = getStudentRecordId(targetStudent);
    const studentName = targetStudent?.display_name || targetStudent?.name || 'this student';
    if (!studentId) {
      setRemoveDialogError('Unable to identify this student record.');
      return;
    }

    setRemovingStudentId(String(studentId));
    setError('');
    setSuccessMsg('');
    setRemoveDialogError('');
    try {
      const res = await fetch(`/api/institution/students/${encodeURIComponent(studentId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setStudents((prev) =>
          prev.filter((item) => String(getStudentRecordId(item)) !== String(studentId))
        );
        setSelectedStudent((prev) =>
          prev && String(getStudentRecordId(prev)) === String(studentId) ? null : prev
        );
        setStudentToRemove(null);
        setSuccessMsg(data.message || `${studentName} removed from institution.`);
      } else {
        setRemoveDialogError(data.message || data.detail || 'Failed to remove student.');
      }
    } catch {
      setRemoveDialogError('Failed to remove student. Please check your connection and try again.');
    } finally {
      setRemovingStudentId(null);
    }
  };

  const handleGenerateInvite = async () => {
    setGeneratingInvite(true);
    setError('');
    try {
      const res = await fetch('/api/institution/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ batch_id: inviteBatchId || null }),
      });
      const data = await res.json();
      if (res.ok) {
        setGeneratedInvite(data);
        fetchData();
      } else {
        setError(data.message || 'Failed to generate invitation');
      }
    } catch {
      setError('Network error generating invitation');
    } finally {
      setGeneratingInvite(false);
    }
  };

  const copyToClipboard = async (text, feedbackKey) => {
    if (copyLocksRef.current.has(feedbackKey)) return;
    copyLocksRef.current.add(feedbackKey);

    const previousTimeout = copyTimeoutsRef.current.get(feedbackKey);
    if (previousTimeout) {
      window.clearTimeout(previousTimeout);
      copyTimeoutsRef.current.delete(feedbackKey);
    }

    setCopyFeedback((current) => ({ ...current, [feedbackKey]: 'copying' }));
    let result = 'error';

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard access is unavailable.');
      }
      await navigator.clipboard.writeText(text);
      result = 'copied';
    } catch {
      result = 'error';
    } finally {
      const operationIsActive = copyLocksRef.current.delete(feedbackKey);
      if (operationIsActive) {
        setCopyFeedback((current) => ({ ...current, [feedbackKey]: result }));
        const timeout = window.setTimeout(() => {
          copyTimeoutsRef.current.delete(feedbackKey);
          setCopyFeedback((current) => {
            if (current[feedbackKey] !== result) return current;
            const next = { ...current };
            delete next[feedbackKey];
            return next;
          });
        }, 2000);
        copyTimeoutsRef.current.set(feedbackKey, timeout);
      }
    }
  };

  const [selectedStudent, setSelectedStudent] = useState(null);
  const pendingRemoveId = studentToRemove ? String(getStudentRecordId(studentToRemove.student)) : '';
  const visibleStudents = students
    .map((student) => ({
      student,
      studentIdDisplay: student?.kcet_student_id ? String(student.kcet_student_id).trim() : generateStudentId(student),
      studentRecordId: getStudentRecordId(student),
    }))
    .filter(({ studentRecordId }) => !pendingRemoveId || String(studentRecordId) !== pendingRemoveId);

  return (
    <>
      <div className="bg-mesh"></div>

      <main className="institution-page" id="studentsPage">
        <header className="institution-page-header">
          <div>
            <h1 className="institution-page-title">
              Manage <span className="institution-page-title-accent">Students</span>
            </h1>
            <p className="institution-page-sub">
              Onboard and view details for all institution students
            </p>
          </div>
          <div className="institution-page-actions" style={{ display: 'flex', gap: '12px' }}>
            <button
              type="button"
              className="btn-institution"
              onClick={() => {
                setGeneratedInvite(null);
                setShowInviteModal(true);
              }}
              style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: '16px', height: '16px' }}><path d="M16 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" /><circle cx="8.5" cy="7" r="4" /><line x1="20" y1="8" x2="20" y2="14" /><line x1="23" y1="11" x2="17" y2="11" /></svg>
              Invite Student
            </button>
          </div>
        </header>

        {error && (
          <div role="alert" style={{ background: 'rgba(220,38,38,0.1)', border: '1px solid var(--red)', borderRadius: '8px', padding: '12px 16px', marginBottom: '20px', color: 'var(--red-l)' }}>
            {error}
          </div>
        )}

        {successMsg && (
          <div role="status" style={{ background: 'rgba(5,150,105,0.1)', border: '1px solid var(--green)', borderRadius: '8px', padding: '12px 16px', marginBottom: '20px', color: 'var(--green-l)' }}>
            {successMsg}
          </div>
        )}

        {/* 2. Linked Students Table */}
        <section className="section-card institution-enrolled-students">
          <div className="section-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div className="section-icon" style={{ background: 'rgba(16, 185, 129, 0.2)' }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 00-3-3.87" /><path d="M16 3.13a4 4 0 010 7.75" /></svg>
              </div>
              <div>
                <h2>Enrolled Students ({visibleStudents.length})</h2>
                <p className="section-sub">View all registered institution students and their profile details</p>
              </div>
            </div>
          </div>

          <div className="section-body" style={{ padding: 0 }}>
            {loading ? (
              <div role="status" aria-busy="true" aria-label="Loading enrolled students">
                <Skeleton variant="table" rows={5} columns={5} />
              </div>
            ) : visibleStudents.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--muted)' }}>
                No students found. Click "Invite Student" to add members.
              </div>
            ) : (
              <div className="responsive-table-wrapper">
                <table className="institution-students-table">
                  <thead>
                    <tr>
                      <th scope="col" className="col-student-name">Student Name</th>
                      <th scope="col" className="col-student-id">Student ID</th>
                      <th scope="col" className="col-student-email">Email</th>
                      <th scope="col" className="col-student-date">Registration Date</th>
                      <th scope="col" className="col-student-actions">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleStudents.map(({ student: s, studentIdDisplay, studentRecordId }, index) => {
                      const isRemoving = String(removingStudentId) === String(studentRecordId);
                      return (
                        <tr key={studentRecordId || index}>
                          <td className="col-student-name">
                            <div className="institution-student-name">{s.display_name}</div>
                          </td>
                          <td className="col-student-id">
                            <span className="institution-student-id-badge">{studentIdDisplay}</span>
                          </td>
                          <td className="col-student-email">
                            <span className="institution-student-email">{s.email}</span>
                          </td>
                          <td className="col-student-date">
                            <span className="institution-student-date">
                              {s.linked_at ? new Date(s.linked_at).toLocaleDateString() : 'Today'}
                            </span>
                          </td>
                          <td className="col-student-actions">
                            <div className="institution-student-actions">
                              <button
                                type="button"
                                className="btn-institution-outline institution-student-action-btn institution-student-action-view"
                                onClick={() => setSelectedStudent({ ...s, _displayStudentId: studentIdDisplay })}
                              >
                                View Details
                              </button>
                              <button
                                type="button"
                                className="institution-student-action-btn institution-student-action-remove"
                                disabled={isRemoving}
                                onClick={() => requestRemoveStudent(s, studentIdDisplay)}
                              >
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* 3. Invitation Status Table */}
        <section className="section-card institution-pending-invitations" style={{ marginTop: '24px' }}>
          <div className="section-card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h2>Invitation Status</h2>
              <p className="section-sub">Track generated invitation codes, statuses, and expiration dates</p>
            </div>
          </div>
          <div className="section-body" style={{ padding: 0 }}>
            {invitations.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '30px', color: 'var(--muted)' }}>
                No active invitations. Click "Invite Student" to generate a code or link.
              </div>
            ) : (
              <div className="responsive-table-wrapper">
                <table className="institution-invitations-table">
                  <thead>
                    <tr>
                      <th scope="col" className="col-invite-code">Invite Code</th>
                      <th scope="col" className="col-invite-status">Status</th>
                      <th scope="col" className="col-invite-expires">Expires At</th>
                      <th scope="col" className="col-invite-copy">Copy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invitations.slice(0, 10).map((inv, idx) => {
                      const feedbackKey = `invitation-link:${inv.code || idx}`;
                      const status = copyFeedback[feedbackKey];
                      return (
                        <tr key={inv.code || idx}>
                          <td className="col-invite-code">
                            <span className="institution-invite-code-badge">
                              {inv.code.slice(0, 16)}...
                            </span>
                          </td>
                          <td className="col-invite-status">
                            <span
                              className={`institution-invite-status-badge ${
                                inv.status === 'pending' ? 'is-pending' : 'is-consumed'
                              }`}
                            >
                              {inv.status}
                            </span>
                          </td>
                          <td className="col-invite-expires">
                            <span className="institution-invite-expires">
                              {inv.expires_at ? new Date(inv.expires_at).toLocaleDateString() : '7 days'}
                            </span>
                          </td>
                          <td className="col-invite-copy">
                            <button
                              type="button"
                              className={`btn-copy${status === 'copied' ? ' is-copied' : ''}`}
                              disabled={status === 'copying'}
                              aria-label={status === 'copied' ? 'Invitation link copied' : 'Copy invitation link'}
                              onClick={() => {
                                const url = `${window.location.origin}/invitation-accept?code=${encodeURIComponent(inv.code)}`;
                                void copyToClipboard(url, feedbackKey);
                              }}
                            >
                              {status === 'copied' ? 'COPIED' : status === 'copying' ? 'Copying…' : 'Copy Link'}
                            </button>
                            {status === 'error' && (
                              <span className="institution-copy-error" role="alert">
                                Could not copy. Check clipboard access and try again.
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Modal: Invite Student */}
      {showInviteModal && (
        <div className="modal-overlay" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="modal-dialog" style={{ width: '480px', maxWidth: '90vw', background: 'var(--color-surface-raised)', border: '1px solid var(--color-border)', borderRadius: '12px', padding: '24px', boxShadow: 'var(--shadow-elevated)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ fontSize: '1.2rem', margin: 0, color: 'var(--text)' }}>Invite Student to Institution</h2>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                style={{ background: 'none', border: 'none', color: 'var(--muted)', fontSize: '1.4rem', cursor: 'pointer' }}
              >
                &times;
              </button>
            </div>

            {!generatedInvite ? (
              <div>
                <p style={{ fontSize: '0.88rem', color: 'var(--muted)', marginBottom: '16px' }}>
                  Generate a single-use onboarding link for a student to join your institution.
                </p>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                  <button
                    type="button"
                    className="btn-institution-outline"
                    onClick={() => setShowInviteModal(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-institution"
                    onClick={handleGenerateInvite}
                    disabled={generatingInvite}
                  >
                    {generatingInvite ? 'Generating...' : 'Generate Invite Link'}
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <div style={{ background: 'rgba(16, 185, 129, 0.1)', border: '1px solid var(--green)', borderRadius: '8px', padding: '12px', marginBottom: '16px', color: 'var(--green-l)', fontSize: '0.85rem' }}>
                  Invitation created! Valid for 7 days.
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', marginBottom: '4px', fontSize: '0.82rem', color: 'var(--muted)' }}>
                    Direct Student Invitation Link:
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="text-input"
                      readOnly
                      style={{ flex: 1, fontSize: '0.82rem' }}
                      value={`${window.location.origin}/invitation-accept?code=${encodeURIComponent(generatedInvite.code)}`}
                    />
                    <button
                      type="button"
                      style={{ padding: '6px 12px', fontSize: '0.82rem', whiteSpace: 'nowrap' }}
                      disabled={copyFeedback['generated-invite-link'] === 'copying'}
                      className={`btn-copy${copyFeedback['generated-invite-link'] === 'copied' ? ' is-copied' : ''}`}
                      onClick={() => void copyToClipboard(
                        `${window.location.origin}/invitation-accept?code=${encodeURIComponent(generatedInvite.code)}`,
                        'generated-invite-link'
                      )}
                    >
                      {copyFeedback['generated-invite-link'] === 'copied'
                        ? 'COPIED'
                        : copyFeedback['generated-invite-link'] === 'copying'
                          ? 'Copying…'
                          : 'Copy Link'}
                    </button>
                  </div>
                  {copyFeedback['generated-invite-link'] === 'error' && (
                    <span className="institution-copy-error" role="alert">
                      Could not copy the link. Check clipboard access and try again.
                    </span>
                  )}
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', marginBottom: '4px', fontSize: '0.82rem', color: 'var(--muted)' }}>
                    Invitation Code:
                  </label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="text-input"
                      readOnly
                      style={{ flex: 1, fontSize: '0.85rem', fontFamily: 'monospace' }}
                      value={generatedInvite.code}
                    />
                    <button
                      type="button"
                      className="btn-institution-outline"
                      style={{ padding: '6px 12px', fontSize: '0.82rem', whiteSpace: 'nowrap' }}
                      disabled={copyFeedback['generated-invite-code'] === 'copying'}
                      onClick={() => void copyToClipboard(generatedInvite.code, 'generated-invite-code')}
                    >
                      {copyFeedback['generated-invite-code'] === 'copied'
                        ? 'COPIED'
                        : copyFeedback['generated-invite-code'] === 'copying'
                          ? 'Copying…'
                          : 'Copy Code'}
                    </button>
                  </div>
                  {copyFeedback['generated-invite-code'] === 'error' && (
                    <span className="institution-copy-error" role="alert">
                      Could not copy the code. Check clipboard access and try again.
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn-institution"
                    onClick={() => setShowInviteModal(false)}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. Student Details Modal */}
      {selectedStudent && (() => {
        const selectedDisplayId = selectedStudent._displayStudentId
          || (selectedStudent.kcet_student_id ? String(selectedStudent.kcet_student_id).trim() : generateStudentId(selectedStudent));
        const selectedJoinedDate = selectedStudent.linked_at
          ? new Date(selectedStudent.linked_at).toLocaleDateString(undefined, {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            })
          : 'Today';

        return (
          <div
            className="institution-student-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="studentDetailsModalTitle"
          >
            <div className="institution-student-modal-card">
              <div className="institution-student-modal-header">
                <div className="institution-student-modal-identity">
                  <div className="institution-student-modal-avatar" aria-hidden="true">
                    {(selectedStudent.display_name || 'S')[0].toUpperCase()}
                  </div>
                  <div className="institution-student-modal-title-group">
                    <h3 id="studentDetailsModalTitle" className="institution-student-modal-name">
                      {selectedStudent.display_name || 'Student'}
                    </h3>
                    <span className="institution-student-id-badge">{selectedDisplayId}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="institution-modal-close-btn"
                  onClick={() => setSelectedStudent(null)}
                  aria-label="Close student details"
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="institution-student-modal-body">
                <section className="institution-student-detail-section" aria-labelledby="studentProfileSectionHeading">
                  <h4 id="studentProfileSectionHeading" className="institution-student-detail-heading">
                    Profile Information
                  </h4>
                  <div className="institution-student-detail-rows">
                    <div className="institution-student-detail-row">
                      <span className="institution-student-detail-label">Student Name</span>
                      <span className="institution-student-detail-value">
                        {selectedStudent.display_name || '—'}
                      </span>
                    </div>
                    <div className="institution-student-detail-row">
                      <span className="institution-student-detail-label">Student ID</span>
                      <span className="institution-student-detail-value institution-student-detail-mono">
                        {selectedDisplayId}
                      </span>
                    </div>
                    <div className="institution-student-detail-row">
                      <span className="institution-student-detail-label">Email Address</span>
                      <span className="institution-student-detail-value institution-student-detail-wrap">
                        {selectedStudent.email || '—'}
                      </span>
                    </div>
                  </div>
                </section>

                <section className="institution-student-detail-section" aria-labelledby="studentEnrollmentSectionHeading">
                  <h4 id="studentEnrollmentSectionHeading" className="institution-student-detail-heading">
                    Enrollment Details
                  </h4>
                  <div className="institution-student-detail-rows">
                    <div className="institution-student-detail-row">
                      <span className="institution-student-detail-label">Membership Status</span>
                      <span className="institution-student-detail-value">
                        <span className="institution-student-status-pill">Active Member</span>
                      </span>
                    </div>
                    <div className="institution-student-detail-row">
                      <span className="institution-student-detail-label">Account Subtype</span>
                      <span className="institution-student-detail-value">Institutional Student</span>
                    </div>
                    <div className="institution-student-detail-row">
                      <span className="institution-student-detail-label">Registration Date</span>
                      <span className="institution-student-detail-value">{selectedJoinedDate}</span>
                    </div>
                  </div>
                </section>
              </div>

              <div className="institution-student-modal-footer">
                <button
                  type="button"
                  className="institution-student-action-btn institution-student-action-remove"
                  disabled={String(removingStudentId) === String(getStudentRecordId(selectedStudent))}
                  onClick={() => requestRemoveStudent(selectedStudent, selectedDisplayId)}
                >
                  Remove Student
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 6. Remove Student Confirmation Dialog */}
      {studentToRemove && (() => {
        const target = studentToRemove.student;
        const targetId = getStudentRecordId(target);
        const isConfirmingRemove = String(removingStudentId) === String(targetId);

        return (
          <div
            className="institution-student-modal-backdrop institution-confirm-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="removeStudentDialogTitle"
          >
            <div className="institution-student-modal-card institution-remove-dialog-card">
              <div className="institution-student-modal-header">
                <div className="institution-remove-dialog-title-wrap">
                  <span className="institution-remove-dialog-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                      <line x1="12" y1="9" x2="12" y2="13" />
                      <line x1="12" y1="17" x2="12.01" y2="17" />
                    </svg>
                  </span>
                  <div>
                    <h3 id="removeStudentDialogTitle" className="institution-student-modal-name">
                      Remove Student
                    </h3>
                    <p className="institution-remove-dialog-subtitle">
                      Confirm removing this student from your institution
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="institution-modal-close-btn"
                  onClick={handleCancelRemoveStudent}
                  disabled={isConfirmingRemove}
                  aria-label="Cancel remove student"
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              <div className="institution-student-modal-body">
                <p className="institution-remove-dialog-description">
                  Are you sure you want to remove the following student from your institution? Click Cancel to restore them to the table, or Confirm Remove to permanently remove them.
                </p>

                <div className="institution-student-detail-section">
                  <div className="institution-student-detail-rows">
                    <div className="institution-student-detail-row">
                      <span className="institution-student-detail-label">Student Name</span>
                      <span className="institution-student-detail-value">
                        {target?.display_name || '—'}
                      </span>
                    </div>
                    <div className="institution-student-detail-row">
                      <span className="institution-student-detail-label">Student ID</span>
                      <span className="institution-student-detail-value institution-student-detail-mono">
                        {studentToRemove.studentIdDisplay}
                      </span>
                    </div>
                    <div className="institution-student-detail-row">
                      <span className="institution-student-detail-label">Email Address</span>
                      <span className="institution-student-detail-value institution-student-detail-wrap">
                        {target?.email || '—'}
                      </span>
                    </div>
                  </div>
                </div>

                {removeDialogError && (
                  <div className="institution-remove-dialog-error" role="alert">
                    {removeDialogError}
                  </div>
                )}
              </div>

              <div className="institution-student-modal-footer institution-remove-dialog-footer">
                <button
                  type="button"
                  className="btn-institution-outline institution-student-action-btn institution-modal-cancel-btn"
                  onClick={handleCancelRemoveStudent}
                  disabled={isConfirmingRemove}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="institution-btn-danger"
                  onClick={() => void handleConfirmRemoveStudent()}
                  disabled={isConfirmingRemove}
                >
                  {isConfirmingRemove ? 'Removing...' : 'Confirm Remove'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
};

export default InstitutionStudents;
