import React from 'react';
import { Routes, Route, Link } from 'react-router-dom';
import { AuthProvider, ProtectedRoute } from './auth.jsx';
import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import PatientDashboard from './pages/PatientDashboard.jsx';
import StaffDashboard from './pages/StaffDashboard.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/patient/login" element={<Login role="patient" />} />
        <Route path="/patient/register" element={<Register />} />
        <Route path="/staff/login" element={<Login role="staff" />} />
        <Route path="/admin/login" element={<Login role="admin" />} />

        <Route
          path="/patient"
          element={
            <ProtectedRoute role="patient">
              <PatientDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff"
          element={
            <ProtectedRoute role="staff">
              <StaffDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute role="admin">
              <AdminDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="*"
          element={
            <div className="center-page">
              <div className="card narrow">
                <h2>Page not found</h2>
                <p className="muted">The page you are looking for does not exist.</p>
                <Link className="btn" to="/">Go home</Link>
              </div>
            </div>
          }
        />
      </Routes>
    </AuthProvider>
  );
}
