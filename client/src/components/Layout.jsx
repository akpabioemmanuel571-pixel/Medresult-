import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { api } from '../api/client.js';

export default function Layout({ children, title, subtitle, actions }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);

  const doLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="app-shell">
      <header className="app-header">
        <Link to={user ? `/${user.role}` : '/'} className="brand">
          <span className="brand-mark">＋</span>
          <span className="brand-name">MedResults</span>
        </Link>
        <div className="header-right">
          {user && (
            <>
              <span className="user-chip">
                <span className="user-role">{user.role}</span>
                {user.name}
              </span>
              <button className="btn btn-ghost" onClick={() => setShowPassword(true)}>
                Change password
              </button>
              <button className="btn btn-ghost" onClick={doLogout}>Log out</button>
            </>
          )}
        </div>
      </header>

      <main className="app-main">
        {(title || actions) && (
          <div className="page-head">
            <div>
              {title && <h1>{title}</h1>}
              {subtitle && <p className="muted">{subtitle}</p>}
            </div>
            {actions && <div className="page-actions">{actions}</div>}
          </div>
        )}
        {children}
      </main>

      {showPassword && <ChangePasswordModal onClose={() => setShowPassword(false)} />}
    </div>
  );
}

function ChangePasswordModal({ onClose }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (next !== confirm) {
      setError('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api.changePassword(current, next);
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Change password</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">×</button>
        </div>

        {done ? (
          <>
            <div className="alert success">Your password has been changed.</div>
            <div className="modal-foot">
              <button className="btn btn-primary" onClick={onClose}>Done</button>
            </div>
          </>
        ) : (
          <>
            {error && <div className="alert error">{error}</div>}
            <form onSubmit={submit} className="form">
              <label>
                Current password
                <input
                  type="password"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  required
                  autoComplete="current-password"
                />
              </label>
              <label>
                New password
                <input
                  type="password"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                  minLength={8}
                  required
                  autoComplete="new-password"
                />
                <span className="hint">At least 8 characters.</span>
              </label>
              <label>
                Confirm new password
                <input
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  minLength={8}
                  required
                  autoComplete="new-password"
                />
              </label>

              <div className="modal-foot">
                <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
                <button className="btn btn-primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Change password'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
