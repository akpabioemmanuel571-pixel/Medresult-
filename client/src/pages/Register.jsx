import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';

export default function Register() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api.register(name.trim(), email.trim(), password);
      navigate('/patient/login', {
        state: { registered: true, registeredEmail: email.trim() },
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="center-page">
      <div className="card narrow auth-card">
        <Link to="/patient/login" className="back-link">← Back to patient login</Link>
        <h2>Create a Patient Account</h2>
        <p className="muted">
          Register with your details to view your test results online.
        </p>

        {error && <div className="alert error">{error}</div>}

        <form onSubmit={submit} className="form">
          <label>
            Full name
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={120}
              autoComplete="name"
              placeholder="e.g. Jane Doe"
            />
          </label>
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              maxLength={254}
              autoComplete="email"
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
              minLength={8}
              maxLength={200}
              autoComplete="new-password"
              placeholder="At least 8 characters"
            />
          </label>
          <label>
            Confirm password
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
              minLength={8}
              maxLength={200}
              autoComplete="new-password"
              placeholder="Re-enter your password"
            />
          </label>
          <button className="btn btn-primary full" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <p className="muted small auth-switch">
          Already have an account? <Link to="/patient/login">Sign in</Link>
        </p>
        <p className="muted small">
          Healthcare professionals: accounts are created by the admin.
        </p>
      </div>
    </div>
  );
}
