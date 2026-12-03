const BASE = import.meta.env.VITE_API_URL || '/api';
const KEY = 'mh_token';

let token = null;
try { token = sessionStorage.getItem(KEY); } catch { /* storage unavailable */ }
let onUnauthorized = () => {};

export const setToken = (t) => {
  token = t;
  try { t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY); } catch { /* ignore */ }
};
export const hasToken = () => !!token;
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data || {}; this.errors = data?.errors || {}; }
}

async function raw(method, path, body) {
  const isForm = body instanceof FormData;
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new ApiError('We could not reach the hospital server. Please check the connection and try again.', 0);
  }
  if (res.status === 401 && token && path !== '/auth/login') onUnauthorized();
  return res;
}

async function request(method, path, body) {
  const res = await raw(method, path, body);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.message || 'Something went wrong. Please try again.', res.status, data);
  return data;
}

export const api = {
  get: (p) => request('GET', p),
  post: (p, b) => request('POST', p, b ?? {}),
  put: (p, b) => request('PUT', p, b ?? {}),
  del: (p) => request('DELETE', p),
};

// PDFs and medical files need the auth header, so they are fetched as a blob and opened in a new tab.
export async function openFile(path) {
  const w = window.open('', '_blank');
  try {
    const res = await raw('GET', path);
    if (!res.ok) throw new ApiError((await res.json().catch(() => ({}))).message || 'The file could not be opened.', res.status);
    const url = URL.createObjectURL(await res.blob());
    if (w) w.location = url; else window.location = url;
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
  } catch (e) {
    if (w) w.close();
    throw e;
  }
}

// Saves a file (for example a CSV statement) to the user's computer; needs the auth header, so it goes through a blob.
export async function downloadFile(path, filename) {
  const res = await raw('GET', path);
  if (!res.ok) throw new ApiError((await res.json().catch(() => ({}))).message || 'The file could not be downloaded.', res.status);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
