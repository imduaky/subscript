/**
 * Multi-backend HTTP API client for SubScript.
 * Stores saved backend profiles and per-backend auth tokens in LocalStorage.
 */

export const STORAGE_KEYS = {
  MODE: 'subscript_mode',               // 'backend' | 'local'
  BACKENDS: 'subscript_backends',       // JSON array of { id, name, url }
  ACTIVE_BACKEND_ID: 'subscript_active_backend_id',
  BACKEND_URL: 'subscript_backend_url', // Legacy fallback
  TOKENS: 'subscript_backend_tokens',   // JSON map { [backendId]: jwt }
  THEME: 'subscript_theme',             // 'system' | 'light' | 'dark'
  COLOR_THEME: 'subscript_color_theme', // 'sky' | 'indigo' | 'sage' | 'teal' | 'lavender' | 'coral'
  VIEW_MODE: 'subscript_view_mode',     // 'bubble' | 'table'
};

function normalizeBackendBase(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) {
    return raw.replace(/\/+$/, '');
  }
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  if (withSlash.replace(/\/+$/, '') === '/api') {
    return '';
  }
  return withSlash.replace(/\/+$/, '');
}

export function buildApiUrl(backendInput, endpoint) {
  const base = normalizeBackendBase(backendInput);
  const path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${base}${path}`;
}

export function loadSavedBackends() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.BACKENDS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    // Migrate legacy single backendUrl if present
    const legacy = localStorage.getItem(STORAGE_KEYS.BACKEND_URL);
    if (legacy) {
      return [{ id: 'default', name: legacy, url: legacy }];
    }
  } catch {
    // ignore corrupted storage
  }
  return [];
}

export function loadBackendTokens() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.TOKENS) || '{}');
  } catch {
    return {};
  }
}

export function saveBackendToken(backendId, token) {
  const tokens = loadBackendTokens();
  if (token) tokens[backendId] = token;
  else delete tokens[backendId];
  localStorage.setItem(STORAGE_KEYS.TOKENS, JSON.stringify(tokens));
}

export async function apiRequest(backendInput, endpoint, options = {}) {
  const url = buildApiUrl(backendInput, endpoint);
  const token = options.token !== undefined ? options.token : null;

  const headers = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const message = (data && data.error) || `HTTP ${res.status}`;
    const err = new Error(message);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}
