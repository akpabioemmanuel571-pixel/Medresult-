import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../auth.jsx';

const titles = {
  patient: { title: 'Patient Login', sub: 'Sign in to view your test results.' },
  staff: { title: 'Healthcare Professional Login', sub: 'Sign in to register patients and post results.' },
  admin: { title: 'Admin Login', sub: 'Sign in to manage the MedResults app.' },
};

export default function Login({ role }) {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};
  const [email, setEmail] = useState(state.registeredEmail || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const meta = titles[role] || titles.patient;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const d = await api.login(email.trim(), password, role);
      setUser(d.user);
      navigate(`/${d.user.role}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center-page">
      <div className="card narrow auth-card">
        <Link to="/" className="back-link">← Back</Link>
        <h2>{meta.title}</h2>
        <p className="muted">{meta.sub}</p>

        {state.registered && !error && (
          <div className="alert success">Account created. Sign in with your email and password.</div>
        )}
        {error && <div className="alert error">{error}</div>}

        <form onSubmit={submit} className="form">
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="username"
              placeholder="you@example.com"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              placeholder="••••••••"
            />
          </label>
          <button className="btn btn-primary full" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        {role === 'patient' && (
          <p className="muted small auth-switch">
            New patient? <Link to="/patient/register">Create an account</Link>
          </p>
        )}
      </div>
    </div>
  );
}
