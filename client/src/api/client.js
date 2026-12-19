const jsonHeaders = { 'Content-Type': 'application/json' };

async function request(url, options = {}) {
  const res = await fetch(url, { credentials: 'include', ...options });
  let data = null;
  try {
    data = await res.json();
  } catch (_e) {
    data = null;
  }
  if (!res.ok) {
    const error = new Error((data && data.error) || `Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return data;
}

export const api = {
  me: () => request('/api/auth/me'),
  login: (email, password, role) =>
    request('/api/auth/login', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ email, password, role }),
    }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  register: (name, email, password) =>
    request('/api/auth/register', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ name, email, password }),
    }),
  changePassword: (current_password, new_password) =>
    request('/api/auth/password', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ current_password, new_password }),
    }),

  // patient
  myResults: () => request('/api/patient/results'),
  myResult: (id) => request(`/api/patient/results/${id}`),

  // staff
  staffPatients: (q = '') => request(`/api/staff/patients${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  registerPatient: (body) =>
    request('/api/staff/patients', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) }),
  staffResults: () => request('/api/staff/results'),
  postResult: (formData) =>
    request('/api/staff/results', { method: 'POST', body: formData }),
  publishResult: (id) =>
    request(`/api/staff/results/${id}/publish`, { method: 'POST' }),

  // admin
  adminDashboard: () => request('/api/admin/dashboard'),
  adminStaff: () => request('/api/admin/staff'),
  createStaff: (body) =>
    request('/api/admin/staff', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(body) }),
  deleteStaff: (id) => request(`/api/admin/staff/${id}`, { method: 'DELETE' }),
};

export const fileUrl = (id) => `/api/results/${id}/file`;
