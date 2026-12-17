import React, { useEffect, useState } from 'react';
import Layout from '../components/Layout.jsx';
import { EmptyState, StatusBadge, formatDate, formatDateTime } from '../components/ui.jsx';
import { api, fileUrl } from '../api/client.js';

export default function PatientDashboard() {
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    api
      .myResults()
      .then((d) => setResults(d.results))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const openResult = async (id) => {
    try {
      const d = await api.myResult(id);
      setSelected(d.result);
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <Layout
      title="My Test Results"
      subtitle="These are the results your healthcare professional has shared with you."
    >
      {error && <div className="alert error">{error}</div>}

      {loading ? (
        <div className="center-inline"><div className="spinner" /></div>
      ) : results.length === 0 ? (
        <EmptyState icon="🧪" title="No results yet">
          When a healthcare professional posts a result for you, it will appear here.
        </EmptyState>
      ) : (
        <div className="result-list">
          {results.map((r) => (
            <button key={r.id} className="result-card" onClick={() => openResult(r.id)}>
              <div className="result-card-main">
                <div className="result-title">{r.test_name}</div>
                <div className="muted small">
                  Test date: {formatDate(r.test_date)} · Posted by {r.staff_name}
                </div>
              </div>
              <div className="result-card-side">
                <StatusBadge status={r.status} />
                <span className="chevron">›</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="modal-backdrop" onClick={() => setSelected(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>{selected.test_name}</h2>
              <button className="icon-btn" onClick={() => setSelected(null)} aria-label="Close">×</button>
            </div>

            <div className="detail-grid">
              <div>
                <div className="detail-label">Test date</div>
                <div>{formatDate(selected.test_date)}</div>
              </div>
              <div>
                <div className="detail-label">Status</div>
                <StatusBadge status={selected.status} />
              </div>
              <div>
                <div className="detail-label">Posted by</div>
                <div>{selected.staff_name}</div>
              </div>
              <div>
                <div className="detail-label">Posted on</div>
                <div>{formatDateTime(selected.created_at)}</div>
              </div>
            </div>

            {selected.notes && (
              <div className="detail-block">
                <div className="detail-label">Result details</div>
                <p className="notes">{selected.notes}</p>
              </div>
            )}

            {selected.has_file && (
              <div className="detail-block">
                <div className="detail-label">Attachment</div>
                <a
                  className="btn btn-primary"
                  href={fileUrl(selected.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  📄 View / download result file
                </a>
              </div>
            )}

            <div className="modal-foot">
              <button className="btn btn-ghost" onClick={() => setSelected(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
