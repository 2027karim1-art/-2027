/**
 * معرّف الجهاز (الهاتف/المتصفح) لعزل جلسات الجرد المتزامنة.
 * يُحفظ محلياً في `localStorage` بحيث يرى كل جهاز جلسته النشطة فقط
 * ولا يستطيع الدخول إلى جلسة نشطة مفتوحة على جهاز آخر.
 */

const DEVICE_ID_STORAGE_KEY = 'alzahra_audit_device_id';
const DEVICE_LABEL_STORAGE_KEY = 'alzahra_audit_device_label';

function generateUuidFallback(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function detectDeviceKind(): string {
  if (typeof navigator === 'undefined') return 'جهاز';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'آيفون';
  if (/iPad/i.test(ua)) return 'آيباد';
  if (/Android/i.test(ua)) return 'أندرويد';
  if (/Mobile/i.test(ua)) return 'هاتف';
  return 'جهاز كمبيوتر';
}

function buildDeviceLabel(deviceId: string): string {
  const suffix = deviceId.replace(/[^a-zA-Z0-9]/g, '').slice(-4).toUpperCase() || '0000';
  return `${detectDeviceKind()} #${suffix}`;
}

export function getAuditDeviceId(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return 'server-session';
    }
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
    const created = generateUuidFallback();
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return 'fallback-device';
  }
}

export function getAuditDeviceLabel(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return 'جهاز';
    }
    const existing = window.localStorage.getItem(DEVICE_LABEL_STORAGE_KEY);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
    const label = buildDeviceLabel(getAuditDeviceId());
    window.localStorage.setItem(DEVICE_LABEL_STORAGE_KEY, label);
    return label;
  } catch {
    return 'جهاز';
  }
}

export interface AuditSessionDeviceFields {
  status?: string | null;
  device_id?: string | null;
}

/**
 * هل هذه الجلسة تابعة لجهاز آخر ونشطة (يُمنع الدخول إليها من هذا الجهاز)؟
 * الجلسات المكتملة أو القديمة (التي لا تملك `device_id`) تظل متاحة.
 */
export function isAuditSessionLockedToOtherDevice(
  session: AuditSessionDeviceFields | null | undefined,
  currentDeviceId: string = getAuditDeviceId()
): boolean {
  if (!session) return false;
  if (session.status !== 'active') return false;
  if (!session.device_id || session.device_id.trim().length === 0) return false;
  return session.device_id !== currentDeviceId;
}

/** هل هذه الجلسة نشطة ومملوكة لهذا الجهاز؟ */
export function isAuditSessionOwnedByCurrentDevice(
  session: AuditSessionDeviceFields | null | undefined,
  currentDeviceId: string = getAuditDeviceId()
): boolean {
  if (!session || session.status !== 'active') return false;
  if (!session.device_id || session.device_id.trim().length === 0) return false;
  return session.device_id === currentDeviceId;
}
