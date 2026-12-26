import React from 'react';
import './index.css';
import './features/settings/statCardsStore';
import './features/settings/declutterStore';
import ReactDOM from 'react-dom/client';
import { logger } from './core/utils/logger';
import App from './App';
import { ReactQueryProvider } from './core/lib/react-query';
import { isSupabaseConfigured, SUPABASE_CONFIG_ERROR } from './lib/supabaseClient';

// --- Auto-recover from stale chunks when a new deployment updates bundle hashes ---
window.addEventListener('vite:preloadError', _event => {
  const reloadKey = 'last_vite_preload_reload';
  const lastReload = sessionStorage.getItem(reloadKey);
  const now = Date.now();
  if (!lastReload || now - parseInt(lastReload, 10) > 10000) {
    sessionStorage.setItem(reloadKey, String(now));
    window.location.reload();
  }
});

// --- Global crash hardening: capture uncaught async rejections and runtime errors ---
window.addEventListener('unhandledrejection', event => {
  const reason: unknown = event.reason;
  const msg =
    reason instanceof Error
      ? reason.message
      : typeof reason === 'string'
        ? reason
        : '';
  const lower = msg.toLowerCase();
  if (lower.includes('abort') || lower.includes('resizeobserver')) {
    event.preventDefault();
    return;
  }
  logger.error('UNHANDLED_REJECTION', 'Uncaught promise rejection', { message: msg || 'unknown' });
});

window.addEventListener('error', event => {
  const msg = event.message ?? '';
  if (msg.toLowerCase().includes('resizeobserver')) {
    return;
  }
  logger.error('RUNTIME_ERROR', 'Uncaught window error', {
    message: msg,
    source: event.filename,
    line: event.lineno,
  });
});

interface SupabaseErrorBody {
  code?: string | undefined;
  message?: string | undefined;
  details?: string | undefined;
  name?: string | undefined;
}

const isSupabaseUrl = (input: RequestInfo | URL | undefined): boolean => {
  if (input === undefined) return false;
  const url =
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return url.includes('supabase') || url.includes('rest/v1') || url.includes('rpc/');
};

const handleFailedSupabaseResponse = async (response: Response): Promise<Response> => {
  try {
    const raw = (await response.clone().json()) as SupabaseErrorBody | null;
    if (raw === null || typeof raw !== 'object') {
      return response;
    }
    const hasErrorShape =
      (raw.code !== undefined && raw.code !== '') ||
      (raw.message !== undefined && raw.message !== '') ||
      (raw.details !== undefined && raw.details !== '');
    if (!hasErrorShape) {
      return response;
    }

    const msg = raw.message ?? '';
    const isAbort = msg.toLowerCase().includes('abort') || raw.name === 'AbortError';
    if (!isAbort) {
      logger.error('DB_ERROR', 'Supabase request failed', {
        status: response.status,
        code: raw.code,
        message: raw.message,
      });
    }

    const shouldMask =
      response.status >= 500 &&
      (raw.code === undefined || raw.code === '') &&
      !/[\u0600-\u06FF]/.test(msg) &&
      !isAbort;

    const payload: SupabaseErrorBody = shouldMask
      ? { ...raw, message: 'حدث خطأ غير متوقع أثناء معالجة البيانات، المرجو المحاولة لاحقاً.' }
      : raw;

    const safeHeaders = new Headers(response.headers);
    safeHeaders.delete('content-length');
    safeHeaders.delete('content-encoding');
    safeHeaders.set('content-type', 'application/json; charset=utf-8');

    return new Response(JSON.stringify(payload), {
      status: response.status,
      statusText: response.statusText,
      headers: safeHeaders,
    });
  } catch {
    return response;
  }
};

// --- Production: Security & Error Masking ---
if (import.meta.env.PROD) {
  // 1. Suppress console.log and disable debug output to prevent data leakage
  // eslint-disable-next-line no-console -- this assignment IS the production suppression itself
  console.log = () => undefined;
  // eslint-disable-next-line no-console -- this assignment IS the production suppression itself
  console.debug = () => undefined;

  // 2. Intercept fetch to mask PG errors from Supabase RPC / PostgREST
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await originalFetch(input, init);
    if (!response.ok && isSupabaseUrl(input)) {
      return handleFailedSupabaseResponse(response);
    }
    return response;
  };
}

// ----------------------------------------
// Service workers caused a production-only bug class:
//   "Failed to load module script ... MIME type text/html"
// An old VitePWA service worker precached a previous deploy's index.html,
// which referenced chunk hashes that no longer exist on the host. The SPA
// fallback then answered those requests with index.html (text/html) and
// the browser refused to execute it as a module.
// Fix: the PWA plugin is REMOVED (no new SW is generated) and any existing
// registration/cache is torn down here — in DEV and PRODUCTION alike — so
// the browser always fetches the CURRENT index.html + current chunks.
if ('serviceWorker' in navigator) {
  try {
    navigator.serviceWorker
      .getRegistrations()
      .then(registrations => {
        for (const registration of registrations) {
          const scriptUrl =
            registration.active?.scriptURL ||
            registration.installing?.scriptURL ||
            registration.waiting?.scriptURL ||
            '';
          // Preserve the Web Push service worker (/sw.js); only tear down legacy PWA/Workbox workers.
          if (scriptUrl.endsWith('/sw.js')) continue;
          registration.unregister().catch((err: unknown) => {
            logger.warn('SW', 'unregister failed', err);
          });
        }
      })
      .catch((err: unknown) => {
        // This catch block handles "The document is in an invalid state" error
        // which can happen during rapid reloads or specific browser states
        logger.warn('SW', 'access failed', err);
      });
  } catch (e) {
    logger.warn('SW', 'not supported or access denied', e);
  }
}

// Clear Workbox/VitePWA caches left behind by the removed service worker.
if ('caches' in window) {
  caches
    .keys()
    .then(keys => {
      const stale = keys.filter(
        k => k.startsWith('workbox-') || k.startsWith('vite-plugin-pwa') || k === 'app-shell'
      );
      for (const name of stale) {
        caches.delete(name).catch((err: unknown) => {
          logger.warn('SW', `cache delete failed: ${name}`, err);
        });
      }
    })
    .catch((err: unknown) => {
      logger.warn('SW', 'cache access failed', err);
    });
}

import { ErrorBoundary } from './core/components/ErrorBoundary';

// ── Supabase setup-error screen ────────────────────────────────────────────────
// Shown instead of the app when Supabase env vars are missing/invalid OUTSIDE
// unit tests, so a misconfigured deployment can never silently run on a mock
// client (empty data / fake success). Unit tests (MODE='test') still use the
// mock client declared in supabaseClient.ts.
const SupabaseSetupErrorScreen: React.FC = () => (
  <div
    dir="rtl"
    style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: '#0f172a',
      color: '#e2e8f0',
      fontFamily: 'Tajawal, Cairo, system-ui, sans-serif',
      padding: 24,
    }}
  >
    <div
      style={{
        maxWidth: 520,
        background: '#1e293b',
        border: '1px solid #334155',
        borderRadius: 16,
        padding: 32,
      }}
    >
      <h1 style={{ fontSize: 20, fontWeight: 800, margin: '0 0 12px', color: '#f8fafc' }}>
        تعذر الاتصال بقاعدة البيانات
      </h1>
      <p style={{ fontSize: 14, lineHeight: 1.8, whiteSpace: 'pre-line', margin: '0 0 16px' }}>
        {SUPABASE_CONFIG_ERROR}
      </p>
      <code
        dir="ltr"
        style={{
          display: 'block',
          background: '#0f172a',
          borderRadius: 8,
          padding: '10px 12px',
          fontSize: 12,
          color: '#93c5fd',
          marginBottom: 16,
        }}
      >
        cp .env.example .env
      </code>
      <p style={{ fontSize: 12, color: '#94a3b8', margin: 0 }}>
        إذا كنت المطوّر، راجع README أو اتصل بمسؤول النظام.
      </p>
    </div>
  </div>
);

const rootElement = document.querySelector('#root');
if (!rootElement) {
  throw new Error('Could not find root element to mount to');
}

const root = ReactDOM.createRoot(rootElement);

if (!isSupabaseConfigured && import.meta.env.MODE !== 'test') {
  root.render(
    <React.StrictMode>
      <SupabaseSetupErrorScreen />
    </React.StrictMode>
  );
} else {
  root.render(
    <React.StrictMode>
      <ErrorBoundary>
        <ReactQueryProvider>
          <App />
        </ReactQueryProvider>
      </ErrorBoundary>
    </React.StrictMode>
  );
}
