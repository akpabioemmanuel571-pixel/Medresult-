import React from 'react';
import { Link } from 'react-router-dom';

export default function Landing() {
  return (
    <div className="landing">
      <header className="landing-header">
        <div className="brand">
          <span className="brand-mark">＋</span>
          <span className="brand-name">MedResults</span>
        </div>
      </header>

      <main className="landing-main">
        <h1>Your test results, online.</h1>
        <p className="lead">
          Healthcare professionals post results securely. Patients log in to view their own
          results — no need to return to the hospital.
        </p>

        <div className="portal-grid">
          <Link to="/patient/login" className="portal-card patient">
            <div className="portal-icon">🧑‍⚕️</div>
            <h2>Patient Login</h2>
            <p>View and download your own test results.</p>
            <span className="btn btn-primary">Open patient portal</span>
          </Link>

          <Link to="/staff/login" className="portal-card staff">
            <div className="portal-icon">🩺</div>
            <h2>Healthcare Professional Login</h2>
            <p>Register patients and post test results.</p>
            <span className="btn btn-primary">Open staff portal</span>
          </Link>
        </div>
      </main>

      <footer className="landing-footer">
        <span>MedResults</span>
        <Link to="/admin/login" className="admin-link">Admin</Link>
      </footer>
    </div>
  );
}
