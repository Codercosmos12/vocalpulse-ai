import {loadCustomGeminiApiKey} from './storage';

export type ApiKeySource = 'custom' | 'vite_env' | 'server_env' | 'none';

export interface ApiKeyStatus {
  configured: boolean;
  source: ApiKeySource;
  message?: string;
}

export const API_KEY_STATUS_EVENT = 'vocalpulse:api-key-status';

let interceptorInstalled = false;

export function getViteEnvGeminiKey(): string {
  try {
    const raw = (import.meta as {env?: Record<string, string | undefined>}).env
      ?.VITE_GEMINI_API_KEY;
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean || clean === 'MY_GEMINI_API_KEY') return '';
    return clean;
  } catch {
    return '';
  }
}

export function getClientResolvedKeyInfo(): {key: string; source: 'custom' | 'vite_env' | 'none'} {
  const custom = loadCustomGeminiApiKey();
  if (custom && custom !== 'MY_GEMINI_API_KEY') {
    return {key: custom, source: 'custom'};
  }
  const viteKey = getViteEnvGeminiKey();
  if (viteKey) {
    return {key: viteKey, source: 'vite_env'};
  }
  return {key: '', source: 'none'};
}

function isLocalApiRequest(input: RequestInfo | URL): boolean {
  try {
    if (typeof input === 'string') {
      return input.startsWith('/api/');
    }
    if (input instanceof URL) {
      return input.origin === window.location.origin && input.pathname.startsWith('/api/');
    }
    if (typeof Request !== 'undefined' && input instanceof Request) {
      const parsed = new URL(input.url, window.location.origin);
      return parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/');
    }
  } catch {
    return false;
  }
  return false;
}

const nativeFetch =
  typeof window !== 'undefined' && typeof window.fetch === 'function'
    ? window.fetch.bind(window)
    : typeof fetch === 'function'
      ? fetch
      : null;

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!nativeFetch) {
    throw new Error('Fetch API is not available in this browser environment.');
  }

  if (!isLocalApiRequest(input)) {
    return nativeFetch(input, init);
  }

  const headers = new Headers(
    init?.headers ??
      (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined),
  );

  const customKey = loadCustomGeminiApiKey();
  if (customKey && customKey !== 'MY_GEMINI_API_KEY') {
    headers.set('x-custom-gemini-key', customKey);
  }

  const viteKey = getViteEnvGeminiKey();
  if (viteKey) {
    headers.set('x-vite-gemini-key', viteKey);
  }

  const response = await nativeFetch(input, {
    ...init,
    headers,
  });

  if (!response.ok && (response.status === 403 || response.status === 503)) {
    try {
      const cloned = response.clone();
      const payload = (await cloned.json()) as {code?: string; error?: string};
      if (payload?.code === 'MISSING_API_KEY' || payload?.code === 'API_KEY_INVALID') {
        window.dispatchEvent(
          new CustomEvent<ApiKeyStatus>(API_KEY_STATUS_EVENT, {
            detail: {
              configured: false,
              source: customKey ? 'custom' : 'none',
              message:
                payload.error ||
                'Please open Settings and paste a free Gemini API key to activate AI voice and lessons.',
            },
          }),
        );
      }
    } catch {
      // Ignore non-JSON errors
    }
  }

  return response;
}

export function installApiFetchInterceptor(): void {
  if (interceptorInstalled || typeof window === 'undefined' || !nativeFetch) {
    return;
  }
  interceptorInstalled = true;

  try {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (descriptor && descriptor.configurable === false) {
      return;
    }
    Object.defineProperty(window, 'fetch', {
      value: apiFetch,
      writable: true,
      configurable: true,
    });
  } catch {
    // Window.fetch may be read-only / getter-only in sandboxed iframes; apiFetch handles /api/* calls directly.
  }
}

export async function checkApiKeyStatus(): Promise<ApiKeyStatus> {
  const clientInfo = getClientResolvedKeyInfo();
  try {
    const res = await apiFetch('/api/key-status');
    if (res.ok) {
      const data = (await res.json()) as {configured?: boolean; source?: ApiKeySource};
      return {
        configured: Boolean(data.configured),
        source: data.source ?? clientInfo.source,
      };
    }
  } catch {
    // Fall back to client-side detection if key-status fails
  }
  return {
    configured: clientInfo.source !== 'none',
    source: clientInfo.source,
  };
}

export function emitApiKeyStatusRefresh(status: ApiKeyStatus): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ApiKeyStatus>(API_KEY_STATUS_EVENT, {detail: status}));
}
