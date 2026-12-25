/**
 * BugReplay Privacy & Data Masking Utility
 * Proposal requirement: "Mask passwords, tokens, payment details and
 * confidential data before capture / storage."
 */

const SENSITIVE_KEYS = [
  'password',
  'passwd',
  'pwd',
  'secret',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'authorization',
  'auth',
  'cookie',
  'set-cookie',
  'api_key',
  'apikey',
  'x-api-key',
  'card',
  'cardnumber',
  'card_number',
  'cc',
  'cvv',
  'cvc',
  'ssn',
  'otp',
  'pin',
];

const CARD_REGEX = /\b(?:\d[ -]*?){13,19}\b/g;
const BEARER_REGEX = /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_REGEX = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g;
const SECRET_KV_REGEX = /((?:password|token|secret|api[_-]?key|cvv|authorization)\s*[:=]\s*["']?)([^"'\s&,;}]+)/gi;

function maskString(value, options = {}) {
  if (typeof value !== 'string') return value;
  const { maskEmails = true, maskCards = true, maskTokens = true } = options;
  let out = value;

  if (maskTokens) {
    out = out.replace(BEARER_REGEX, '$1[REDACTED_TOKEN]');
    out = out.replace(JWT_REGEX, '[REDACTED_JWT]');
    out = out.replace(SECRET_KV_REGEX, '$1[REDACTED]');
  }
  if (maskCards) {
    out = out.replace(CARD_REGEX, (match) => {
      const digits = match.replace(/\D/g, '');
      if (digits.length >= 13 && digits.length <= 19) {
        return `****-****-****-${digits.slice(-4)}`;
      }
      return match;
    });
  }
  if (maskEmails) {
    out = out.replace(EMAIL_REGEX, (email) => {
      const [local, domain] = email.split('@');
      if (!domain) return '[REDACTED_EMAIL]';
      return `${local.slice(0, 1)}***@${domain}`;
    });
  }
  return out;
}

function isSensitiveKey(key) {
  const normalized = String(key).toLowerCase().trim();
  return SENSITIVE_KEYS.some((s) => normalized === s || normalized.includes(s));
}

function sanitizeData(input, options = {}, depth = 0) {
  if (depth > 8) return "[REDACTED]";
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') return maskString(input, options);
  if (typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeData(item, options, depth + 1));
  }

  const output = {};
  for (const [key, val] of Object.entries(input)) {
    if (['__proto__','constructor','prototype'].includes(key)) continue;
    if (key === 'value' || isSensitiveKey(key)) {
      if (typeof val === 'string' && key.toLowerCase().includes('card')) {
        const digits = val.replace(/\D/g, '');
        output[key] = digits.length >= 4 ? `****-****-****-${digits.slice(-4)}` : '[REDACTED_CARD]';
      } else {
        output[key] = '[REDACTED]';
      }
    } else {
      output[key] = sanitizeData(val, options, depth + 1);
    }
  }
  return output;
}

function sanitizeBugPayload(payload, rules = {}) {
  const opts = {
    maskEmails: rules.maskEmails !== false,
    maskCards: rules.maskCards !== false,
    maskTokens: rules.maskTokens !== false,
  };
  return sanitizeData(payload, opts);
}

module.exports = { sanitizeData, sanitizeBugPayload, maskString, isSensitiveKey };
