// ============================================
// Error Boundary - حدود الأخطاء المخصصة
// Spark
// ============================================

import { Component, useState, useCallback, type ErrorInfo, type ReactNode } from 'react';
import { AppError, ErrorCode, type UnknownRecord } from '../types/common';
import { logger } from '../utils/logger';

/** مفتاح localStorage لتخزين سجل الأخطاء */
const ERROR_LOG_KEY = 'app_error_log';
const MAX_ERROR_LOG = 10;

function logErrorToStorage(error: Error, errorInfo: ErrorInfo): void {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ERROR_LOG_KEY) || '[]');
    const existing = Array.isArray(parsed) ? parsed : [];
    const entry = {
      message: error.message,
      stack: error.stack?.slice(0, 500) || '',
      componentStack: errorInfo.componentStack?.slice(0, 500) || '',
      time: new Date().toISOString(),
      url: window.location.href,
    };
    existing.unshift(entry);
    if (existing.length > MAX_ERROR_LOG) existing.pop();
    localStorage.setItem(ERROR_LOG_KEY, JSON.stringify(existing));
  } catch {
    /* noop - localStorage قد يكون ممتلئاً */
  }
}

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: AppError, errorInfo: UnknownRecord) => void;
  resetKeys?: unknown[];
  inline?: boolean;
  /** Disable automatic full-page reload on chunk errors (e.g. per-tab isolation in MultiViewContainer). */
  disableAutoReload?: boolean;
  /** Show technical details box and copy-error-details action even in production builds. */
  showDetails?: boolean;
}

interface State {
  hasError: boolean;
  error: AppError | null;
  errorInfo: ErrorInfo | null;
  copied: boolean;
}

/**
 * Error Boundary Component
 * catches React errors and displays fallback UI
 *
 * @example
 * <ErrorBoundary>
 *   <MyComponent />
 * </ErrorBoundary>
 */
export class ErrorBoundary extends Component<Props, State> {
  private copyTimerId: ReturnType<typeof setTimeout> | null = null;

  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null, copied: false };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    const appError =
      error instanceof AppError ? error : new AppError(error.message, ErrorCode.UNKNOWN, 500);

    return { hasError: true, error: appError };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    const appError =
      error instanceof AppError ? error : new AppError(error.message, ErrorCode.UNKNOWN, 500);

    logger.error('ErrorBoundary', 'Caught error', { appError, errorInfo });
    logErrorToStorage(error, errorInfo);
    this.setState({ errorInfo });

    // Handle dynamic import / chunk load failures (common after new deployments)
    const isChunkError =
      error.message.includes('Failed to fetch dynamically imported module') ||
      error.message.includes('MIME type') ||
      error.name === 'ChunkLoadError';

    if (isChunkError && !this.props.disableAutoReload) {
      logger.warn(
        'ErrorBoundary',
        'Detected chunk load error. Attempting to recover by reloading...'
      );

      // Try to auto-reload once per session to fix the version mismatch
      const lastReload = sessionStorage.getItem('last_chunk_error_reload');
      const now = Date.now();

      // If we haven't reloaded for a chunk error in the last 10 seconds, do it once
      if (!lastReload || now - parseInt(lastReload) > 10000) {
        sessionStorage.setItem('last_chunk_error_reload', now.toString());
        window.location.reload();
        return;
      }
    }

    this.props.onError?.(appError, errorInfo as unknown as UnknownRecord);
  }

  componentDidUpdate(prevProps: Props) {
    // Reset error state when resetKeys change
    if (this.props.resetKeys && prevProps.resetKeys) {
      const hasResetKeyChanged = this.props.resetKeys.some(
        (key, index) => key !== prevProps.resetKeys?.[index]
      );

      if (hasResetKeyChanged && this.state.hasError) {
        this.setState({ hasError: false, error: null, errorInfo: null, copied: false });
      }
    }
  }

  componentWillUnmount() {
    if (this.copyTimerId !== null) {
      clearTimeout(this.copyTimerId);
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null, copied: false });
  };

  private copyErrorDetails = () => {
    const { error, errorInfo } = this.state;
    const details = [
      `Error: ${error?.message ?? 'Unknown'}`,
      `Stack: ${error?.stack ?? 'N/A'}`,
      `Component Stack: ${errorInfo?.componentStack ?? 'N/A'}`,
      `Time: ${new Date().toISOString()}`,
    ].join('\n\n');
    navigator.clipboard
      .writeText(details)
      .then(() => {
        this.setState({ copied: true });
        if (this.copyTimerId !== null) clearTimeout(this.copyTimerId);
        this.copyTimerId = setTimeout(() => {
          this.setState({ copied: false });
          this.copyTimerId = null;
        }, 2000);
      })
      .catch(() => {
        // Fallback: user can still manually select text from the technical details box
      });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const errorMsg = this.state.error?.message || '';
      const componentStack = this.state.errorInfo?.componentStack ?? '';
      const isVersionMismatch =
        errorMsg.includes('Failed to fetch dynamically imported module') ||
        errorMsg.includes('MIME type');

      const { inline, disableAutoReload, showDetails } = this.props;
      const isEn = typeof document !== 'undefined' && document.documentElement.lang === 'en';
      const texts = isEn
        ? {
            title: isVersionMismatch ? 'Update available' : 'An error occurred in this section.',
            message: isVersionMismatch
              ? 'A newer version of the system is available. Please reload.'
              : 'This section encountered a problem. You can dismiss and retry, or reload the full page.',
            reload: isVersionMismatch ? 'Update Now' : 'Reload Page',
            retry: 'Dismiss & Retry',
            copy: 'Copy Error Details',
            copied: '✓ Copied!',
            details: 'Technical Details',
          }
        : {
            title: isVersionMismatch ? 'تحديث متوفر' : 'حدث خطأ غير متوقع',
            message: isVersionMismatch
              ? 'يبدو أن هناك نسخة جديدة من النظام متوفرة. يرجى التحديث.'
              : 'نعتذر عن هذا الخلل الموضعي. يرجى المحاولة مرة أخرى.',
            reload: isVersionMismatch ? 'تحديث الآن' : 'إعادة تحميل الصفحة',
            retry: 'حاول مرة أخرى',
            copy: 'نسخ تفاصيل الخطأ',
            copied: '✓ تم النسخ!',
            details: 'التفاصيل التقنية',
          };

      const shouldShowDetails = Boolean((showDetails || import.meta.env.DEV) && this.state.error);
      const canRetry = !isVersionMismatch || Boolean(disableAutoReload);

      return (
        <div
          className={
            inline
              ? 'flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-6 text-center dark:border-slate-800 dark:bg-slate-900'
              : 'flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-slate-950'
          }
        >
          <div
            className={
              inline
                ? 'w-full max-w-lg'
                : 'w-full max-w-md rounded-3xl border border-slate-200 bg-[var(--app-surface)] p-8 text-center shadow-2xl dark:border-slate-800'
            }
          >
            <div
              className={
                inline
                  ? 'mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 dark:bg-rose-900/30'
                  : 'mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-rose-100 dark:bg-rose-900/30'
              }
            >
              <svg
                className={
                  inline
                    ? 'h-6 w-6 text-rose-600 dark:text-rose-400'
                    : 'h-10 w-10 text-rose-600 dark:text-rose-400'
                }
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
            </div>

            <h2
              className={
                inline
                  ? 'mb-2 text-lg font-bold text-slate-900 dark:text-white'
                  : 'mb-3 text-2xl font-bold text-slate-900 dark:text-white'
              }
            >
              {texts.title}
            </h2>

            <p
              className={
                inline
                  ? 'mb-6 text-sm text-slate-600 dark:text-slate-400'
                  : 'mb-8 leading-relaxed text-slate-600 dark:text-slate-400'
              }
            >
              {texts.message}
            </p>

            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => {
                  window.location.reload();
                }}
                className="w-full rounded-2xl bg-blue-600 px-6 py-3 font-bold text-white shadow-lg shadow-blue-500/20 transition-all hover:bg-blue-700 active:scale-95"
              >
                {texts.reload}
              </button>

              {canRetry && (
                <button
                  type="button"
                  onClick={this.handleReset}
                  className="w-full rounded-2xl bg-slate-100 px-6 py-3 font-bold text-slate-700 transition-all hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  {texts.retry}
                </button>
              )}

              {showDetails && (
                <button
                  type="button"
                  onClick={this.copyErrorDetails}
                  className={
                    this.state.copied
                      ? 'w-full rounded-2xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white transition-all'
                      : 'w-full rounded-2xl border border-slate-300 bg-white px-6 py-2.5 text-sm font-bold text-slate-700 transition-all hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                  }
                >
                  {this.state.copied ? texts.copied : texts.copy}
                </button>
              )}
            </div>

            {shouldShowDetails && (
              <div
                dir="ltr"
                className="mt-6 max-h-48 overflow-auto rounded-xl border border-slate-200 bg-slate-100/80 p-3 text-left font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-black/20 dark:text-slate-400"
              >
                <strong className="mb-1 block text-slate-700 dark:text-slate-300">
                  {texts.details}:
                </strong>
                <pre className="whitespace-pre-wrap break-all">
                  {errorMsg || 'Unknown error'}
                  {componentStack ? `\n\nComponent Stack:\n${componentStack}` : ''}
                </pre>
              </div>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

/**
 * Hook for using Error Boundary functionality in functional components
 */
export const useErrorBoundary = () => {
  const [error, setError] = useState<AppError | null>(null);

  const showError = useCallback((appError: AppError) => {
    setError(appError);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return { error, showError, clearError };
};

export default ErrorBoundary;
