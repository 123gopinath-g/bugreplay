/**
 * Client-side privacy masking helper mirroring backend/src/utils/privacy.js
 * Masks sensitive values BEFORE they leave the browser.
 */
export function maskPreviewValue(key, rawValue) {
  const k = String(key || '').toLowerCase();
  const v = String(rawValue || '');
  if (!v) return '';
  if (k.includes('pass') || k.includes('cvv') || k.includes('token') || k.includes('secret')) {
    return '[REDACTED]';
  }
  if (k.includes('card')) {
    const digits = v.replace(/\D/g, '');
    return digits.length >= 4 ? `****-****-****-${digits.slice(-4)}` : '[REDACTED_CARD]';
  }
  if (k.includes('email') && v.includes('@')) {
    const [local, domain] = v.split('@');
    return `${local.slice(0, 1)}***@${domain}`;
  }
  return v;
}

export function detectBrowser() {
  const ua = navigator.userAgent;
  if (ua.includes('Edg/')) return 'Edge';
  if (ua.includes('Firefox/')) return 'Firefox';
  if (ua.includes('Safari/') && !ua.includes('Chrome/')) return 'Safari';
  if (ua.includes('Chrome/')) return 'Chrome';
  return 'Browser';
}

export function detectOS() {
  const ua = navigator.userAgent;
  if (ua.includes('Windows')) return 'Windows 11';
  if (ua.includes('Mac OS X')) return 'macOS';
  if (ua.includes('Android')) return 'Android';
  if (ua.includes('iPhone') || ua.includes('iPad')) return 'iOS';
  if (ua.includes('Linux')) return 'Linux';
  return 'Desktop';
}

export function formatRelativeTime(iso) {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}
