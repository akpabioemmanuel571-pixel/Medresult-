import React, { useEffect, useState } from 'react';
import Layout from '../components/Layout.jsx';
import { EmptyState, StatusBadge, formatDateTime, formatDate } from '../components/ui.jsx';
import { api } from '../api/client.js';

export default function AdminDashboard() {
  const [data, setData] = useState(null);
  const [staff, setStaff] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const load = async () => {
    try {
      const [d, s] = await Promise.all([api.adminDashboard(), api.adminStaff()]);
      setData(d);
      setStaff(s.staff);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const createStaff = async (e) => {
    e.preventDefault();
    setFormError('');
    setBusy(true);
    try {
      const d = await api.createStaff(form);
      setStaff((prev) => [...prev, d.staff]);
      setForm({ name: '', email: '', password: '' });
      setShowCreate(false);
      setNotice(`Staff account "${d.staff.name}" created.`);
      load();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const removeStaff = async (s) => {
    if (!window.confirm(`Remove staff account "${s.name}"?`)) return;
    try {
      await api.deleteStaff(s.id);
      setStaff((prev) => prev.filter((x) => x.id !== s.id));
      setNotice(`Staff account "${s.name}" removed.`);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Layout
      title="Admin"
      subtitle="Overview of activity in MedResults."
      actions={
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
          + Add staff account
        </button>
      }
    >
      {error && <div className="alert error">{error}</div>}
      {notice && <div className="alert success">{notice}</div>}

      {loading ? (
        <div className="center-inline"><div className="spinner" /></div>
      ) : (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-value">{data.totals.patients}</div>
              <div className="stat-label">Patients</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{data.totals.staff}</div>
              <div className="stat-label">Staff accounts</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{data.totals.results}</div>
              <div className="stat-label">Results posted</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{data.totals.resultsReady}</div>
              <div className="stat-label">Results ready</div>
            </div>
          </div>

          {!data.emailConfigured && (
            <div className="alert info">
              Email alerts are not configured. Results still appear in the patient portal. Add SMTP
              settings to <code>.env</code> to enable email notifications.
            </div>
          )}

          <div className="two-col">
            <div className="card">
              <h3>Recent results</h3>
              {data.recentResults.length === 0 ? (
                <EmptyState icon="🧪" title="No results yet" />
              ) : (
                <div className="table-wrap">
                  <table className="table compact">
                    <thead>
                      <tr>
                        <th>Patient</th>
                        <th>Test</th>
                        <th>Status</th>
                        <th>Posted by</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recentResults.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <div className="strong">{r.patient_name}</div>
                            <div className="muted small">{formatDate(r.test_date)}</div>
                          </td>
                          <td>{r.test_name}</td>
                          <td><StatusBadge status={r.status} /></td>
                          <td className="muted small">{r.staff_name}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <h3>Recent patients</h3>
              {data.recentPatients.length === 0 ? (
                <EmptyState icon="🧑‍⚕️" title="No patients yet" />
              ) : (
                <ul className="simple-list">
                  {data.recentPatients.map((p) => (
                    <li key={p.id}>
                      <div>
                        <div className="strong">{p.name}</div>
                        <div className="muted small">{p.email}</div>
                      </div>
                      <span className="muted small">{formatDateTime(p.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="card">
            <h3>Staff accounts</h3>
            {staff.length === 0 ? (
              <EmptyState icon="🩺" title="No staff accounts yet">
                Add a staff account so healthcare professionals can register patients and post results.
              </EmptyState>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Created</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {staff.map((s) => (
                      <tr key={s.id}>
                        <td className="strong">{s.name}</td>
                        <td>{s.email}</td>
                        <td className="muted small">{formatDateTime(s.created_at)}</td>
                        <td>
                          <button className="btn btn-small danger" onClick={() => removeStaff(s)}>
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {showCreate && (
        <div className="modal-backdrop" onClick={() => setShowCreate(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>Add staff account</h2>
              <button className="icon-btn" onClick={() => setShowCreate(false)} aria-label="Close">×</button>
            </div>
            <p className="muted small">
              Healthcare professionals use this account to register patients and post results.
            </p>

            {formError && <div className="alert error">{formError}</div>}

            <form onSubmit={createStaff} className="form">
              <label>
                Full name
                <input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  required
                />
              </label>
              <label>
                Email
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  required
                />
              </label>
              <label>
                Password
                <input
                  type="text"
                  value={form.password}
                  onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                  minLength={8}
                  placeholder="At least 8 characters"
                  required
                />
              </label>

              <div className="modal-foot">
                <button type="button" className="btn btn-ghost" onClick={() => setShowCreate(false)}>
                  Cancel
                </button>
                <button className="btn btn-primary" disabled={busy}>
                  {busy ? 'Creating…' : 'Create account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
}
