export function normalizeApiBaseUrl(configuredValue: string | undefined, isDevelopment: boolean): string {
  const configured = configuredValue?.trim();
  if (!configured) return '';

  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error('VITE_API_BASE_URL doit être une URL absolue valide.');
  }
  const localDevelopmentHost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const publicHostname =
    url.hostname.includes('.') &&
    !localDevelopmentHost &&
    !url.hostname.endsWith('.localhost') &&
    !url.hostname.endsWith('.local') &&
    !url.hostname.startsWith('[') &&
    !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(url.hostname);
  if (
    (url.protocol !== 'https:' && !(isDevelopment && localDevelopmentHost && url.protocol === 'http:')) ||
    (url.protocol === 'https:' && !publicHostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname.replace(/\/+$/, '') !== '/api'
  ) {
    throw new Error('VITE_API_BASE_URL doit être une URL HTTPS publique terminant par /api.');
  }
  return `${url.origin}/api`;
}

const configuredApiBase = normalizeApiBaseUrl(
  import.meta.env.VITE_API_BASE_URL,
  import.meta.env.DEV,
);

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return configuredApiBase
    ? `${configuredApiBase}${normalizedPath}`
    : `/api${normalizedPath}`;
}

export function configuredApiBaseUrl(): string | null {
  return configuredApiBase || null;
}
