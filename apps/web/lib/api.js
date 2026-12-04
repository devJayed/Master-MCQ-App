export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.NODE_ENV === 'production'
    ? 'https://master-mcq-app-api.vercel.app/api'
    : 'http://localhost:5000/api');

let refreshPromise;

const refreshSession = () => {
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    }).finally(() => {
      refreshPromise = undefined;
    });
  }
  return refreshPromise;
};

export async function api(path, options = {}) {
  const headers = new Headers(options.headers);
  if (typeof FormData !== 'undefined' && options.body instanceof FormData) {
    // The browser adds the multipart boundary together with the content type.
    headers.delete('Content-Type');
  } else if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const request = () =>
    fetch(`${API_URL}${path}`, {
      ...options,
      headers,
      credentials: 'include',
      cache: 'no-store',
    });
  let response = await request();
  const unauthenticatedAuthPaths = new Set([
    '/auth/login',
    '/auth/login/mfa',
    '/auth/register',
    '/auth/refresh',
    '/auth/forgot-password',
    '/auth/reset-password',
    '/auth/verify-email',
    '/auth/resend-verification',
  ]);
  const canRefresh = !unauthenticatedAuthPaths.has(path);
  if (response.status === 401 && typeof window !== 'undefined' && canRefresh) {
    const refreshed = await refreshSession();
    if (refreshed.ok) response = await request();
  }
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw Object.assign(new Error(result?.message || 'The request failed. Please try again.'), {
      status: response.status,
    });
  }
  return response.status === 204 ? null : response.json();
}
