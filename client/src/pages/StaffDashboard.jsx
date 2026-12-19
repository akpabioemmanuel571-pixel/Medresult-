import React, { useEffect, useState } from 'react';
import Layout from '../components/Layout.jsx';
import { EmptyState, StatusBadge, formatDate, formatDateTime } from '../components/ui.jsx';
import { api } from '../api/client.js';

const today = () => new Date().toISOString().slice(0, 10);

export default function StaffDashboard() {
  const [tab, setTab] = useState('results');
  const [patients, setPatients] = useState([]);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [query, setQuery] = useState('');
  const [showRegister, setShowRegister] = useState(false);
  const [patientForm, setPatientForm] = useState({ name: '', email: '', password: '' });
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const [resultForm, setResultForm] = useState({
    patient_id: '',
    test_name: '',
    test_date: today(),
    status: 'ready',
    notes: '',
    file: null,
  });
  const [resultBusy, setResultBusy] = useState(false);
  const [resultError, setResultError] = useState('');
  const [resultNotice, setResultNotice] = useState('');
  const [publishing, setPublishing] = useState(null);

  const loadPatients = async (q = '') => {
    try {
      const d = await api.staffPatients(q);
      setPatients(d.patients);
    } catch (e) {
      setError(e.message);
    }
  };

  const loadResults = async () => {
    try {
      const d = await api.staffResults();
      setResults(d.results);
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => {
    Promise.all([loadPatients(), loadResults()]).finally(() => setLoading(false));
  }, []);

  const searchPatients = (e) => {
    e.preventDefault();
    loadPatients(query.trim());
  };

  const registerPatient = async (e) => {
    e.preventDefault();
    setFormError('');
    setFormBusy(true);
    try {
      const d = await api.registerPatient(patientForm);
      setPatients((prev) => [d.patient, ...prev]);
      setResultForm((f) => ({ ...f, patient_id: String(d.patient.id) }));
      setShowRegister(false);
      setPatientForm({ name: '', email: '', password: '' });
      setNotice(`Patient "${d.patient.name}" registered. You can now post a result for them.`);
      setTab('post');
    } catch (err) {
      setFormError(err.message);
    } finally {
      setFormBusy(false);
    }
  };

  const postResult = async (e) => {
    e.preventDefault();
    setResultError('');
    setResultNotice('');
    if (!resultForm.patient_id) {
      setResultError('Please select a patient.');
      return;
    }
    setResultBusy(true);
    try {
      const fd = new FormData();
      fd.append('patient_id', resultForm.patient_id);
      fd.append('test_name', resultForm.test_name);
      fd.append('test_date', resultForm.test_date);
      fd.append('status', resultForm.status);
      fd.append('notes', resultForm.notes);
      if (resultForm.file) fd.append('file', resultForm.file);

      const d = await api.postResult(fd);
      const patient = patients.find((p) => String(p.id) === String(resultForm.patient_id));

      let msg = `Result posted for ${patient ? patient.name : 'patient'}.`;
      if (resultForm.status === 'ready') {
        if (d.email && d.email.sent) msg += ' An email alert was sent to the patient.';
        else if (d.email && d.email.reason === 'not_configured')
          msg += ' (Email alerts are not configured yet, so no email was sent.)';
        else if (d.email && d.email.reason === 'send_failed')
          msg += ' (The result was saved, but the email alert could not be sent.)';
      }
      setResultNotice(msg);
      setResultForm({ patient_id: '', test_name: '', test_date: today(), status: 'ready', notes: '', file: null });
      document.getElementById('result-file') && (document.getElementById('result-file').value = '');
      await loadResults();
    } catch (err) {
      setResultError(err.message);
    } finally {
      setResultBusy(false);
    }
  };

  const publishResult = async (r) => {
    setError('');
    setNotice('');
    setPublishing(r.id);
    try {
      const d = await api.publishResult(r.id);
      let msg = `Result "${r.test_name}" for ${r.patient_name} is now published.`;
      if (d.email && d.email.sent) msg += ' The patient was emailed.';
      else if (d.email && d.email.reason === 'not_configured')
        msg += ' (Email alerts are not configured, so no email was sent.)';
      else if (d.email && d.email.reason === 'send_failed')
        msg += ' (The email alert could not be sent.)';
      setNotice(msg);
      await loadResults();
    } catch (err) {
      setError(err.message);
    } finally {
      setPublishing(null);
    }
  };

  return (
    <Layout
      title="Healthcare Professional"
      subtitle="Register patients and share their test results securely."
      actions={
        <button className="btn btn-primary" onClick={() => setShowRegister(true)}>
          + Register patient
        </button>
      }
    >
      {notice && <div className="alert success">{notice}</div>}
      {error && <div className="alert error">{error}</div>}

      <div className="tabs">
        <button className={`tab ${tab === 'results' ? 'active' : ''}`} onClick={() => setTab('results')}>
          Posted results
        </button>
        <button className={`tab ${tab === 'post' ? 'active' : ''}`} onClick={() => setTab('post')}>
          Post a result
        </button>
        <button className={`tab ${tab === 'patients' ? 'active' : ''}`} onClick={() => setTab('patients')}>
          Patients ({patients.length})
        </button>
      </div>

      {tab === 'results' && (
        <div className="card">
          {loading ? (
            <div className="center-inline"><div className="spinner" /></div>
          ) : results.length === 0 ? (
            <EmptyState icon="🧪" title="No results posted yet">
              Register a patient and post their first result.
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Test</th>
                    <th>Test date</th>
                    <th>Status</th>
                    <th>File</th>
                    <th>Posted</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <div className="strong">{r.patient_name}</div>
                        <div className="muted small">{r.patient_email}</div>
                      </td>
                      <td>{r.test_name}</td>
                      <td>{formatDate(r.test_date)}</td>
                      <td><StatusBadge status={r.status} /></td>
                      <td>{r.has_file ? '📎' : '—'}</td>
                      <td className="muted small">{formatDateTime(r.created_at)}</td>
                      <td>
                        {r.status === 'pending' ? (
                          <button
                            className="btn btn-small btn-primary"
                            disabled={publishing === r.id}
                            onClick={() => publishResult(r)}
                          >
                            {publishing === r.id ? 'Publishing…' : 'Publish'}
                          </button>
                        ) : (
                          <span className="muted small">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'post' && (
        <div className="card">
          <h3>Post a test result</h3>
          <p className="muted small">
            Select the patient whose result you are posting. If email alerts are configured, the
            patient will be emailed when a result is marked “Ready”.
          </p>

          {resultError && <div className="alert error">{resultError}</div>}
          {resultNotice && <div className="alert success">{resultNotice}</div>}

          <form onSubmit={postResult} className="form grid-form">
            <label className="span-2">
              Patient
              <select
                value={resultForm.patient_id}
                onChange={(e) => setResultForm((f) => ({ ...f, patient_id: e.target.value }))}
                required
              >
                <option value="">Select a patient…</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.email}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Test name
              <input
                value={resultForm.test_name}
                onChange={(e) => setResultForm((f) => ({ ...f, test_name: e.target.value }))}
                placeholder="e.g. Full Blood Count"
                required
              />
            </label>

            <label>
              Test date
              <input
                type="date"
                value={resultForm.test_date}
                onChange={(e) => setResultForm((f) => ({ ...f, test_date: e.target.value }))}
                required
              />
            </label>

            <label>
              Status
              <select
                value={resultForm.status}
                onChange={(e) => setResultForm((f) => ({ ...f, status: e.target.value }))}
              >
                <option value="ready">Ready (visible to patient)</option>
                <option value="pending">Pending (hidden from patient)</option>
              </select>
            </label>

            <label>
              Result file (optional)
              <input
                id="result-file"
                type="file"
                accept=".pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => setResultForm((f) => ({ ...f, file: e.target.files[0] || null }))}
              />
              <span className="hint">PDF, PNG, JPG or WEBP · max 10 MB</span>
            </label>

            <label className="span-2">
              Result details / notes
              <textarea
                rows={5}
                value={resultForm.notes}
                onChange={(e) => setResultForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Enter the result values, reference ranges, remarks, etc."
              />
            </label>

            <div className="span-2 form-actions">
              <button className="btn btn-primary" disabled={resultBusy}>
                {resultBusy ? 'Posting…' : 'Post result'}
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === 'patients' && (
        <div className="card">
          <form onSubmit={searchPatients} className="search-row">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search patients by name or email…"
            />
            <button className="btn">Search</button>
          </form>

          {patients.length === 0 ? (
            <EmptyState icon="🧑‍⚕️" title="No patients yet">
              Register a patient using the email they gave you.
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Registered</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {patients.map((p) => (
                    <tr key={p.id}>
                      <td className="strong">{p.name}</td>
                      <td>{p.email}</td>
                      <td className="muted small">{formatDateTime(p.created_at)}</td>
                      <td>
                        <button
                          className="btn btn-small"
                          onClick={() => {
                            setResultForm((f) => ({ ...f, patient_id: String(p.id) }));
                            setTab('post');
                          }}
                        >
                          Post result
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {showRegister && (
        <div className="modal-backdrop" onClick={() => setShowRegister(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>Register a patient</h2>
              <button className="icon-btn" onClick={() => setShowRegister(false)} aria-label="Close">×</button>
            </div>
            <p className="muted small">
              Use the email address the patient provided at the hospital. They will log in with
              this email and the temporary password you set here.
            </p>

            {formError && <div className="alert error">{formError}</div>}

            <form onSubmit={registerPatient} className="form">
              <label>
                Full name
                <input
                  value={patientForm.name}
                  onChange={(e) => setPatientForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Jane Doe"
                  required
                />
              </label>
              <label>
                Email
                <input
                  type="email"
                  value={patientForm.email}
                  onChange={(e) => setPatientForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="patient@example.com"
                  required
                />
              </label>
              <label>
                Temporary password
                <input
                  type="text"
                  value={patientForm.password}
                  onChange={(e) => setPatientForm((f) => ({ ...f, password: e.target.value }))}
                  placeholder="At least 8 characters"
                  minLength={8}
                  required
                />
                <span className="hint">Share this temporary password with the patient.</span>
              </label>

              <div className="modal-foot">
                <button type="button" className="btn btn-ghost" onClick={() => setShowRegister(false)}>
                  Cancel
                </button>
                <button className="btn btn-primary" disabled={formBusy}>
                  {formBusy ? 'Registering…' : 'Register patient'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
}
