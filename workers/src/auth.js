/**
 * ============================================================
 *  auth.js — Authentication Middleware for Cloudflare Workers
 *  MG Invoice API Middleware
 * ============================================================
 */

/**
 * In-memory rate limit store.
 * Note: In Workers, each isolate has its own memory,
 * so this provides per-isolate rate limiting.
 * For stricter limits, use Durable Objects or KV.
 */
const rateLimitStore = new Map();

/**
 * Validate API key from request headers.
 *
 * @param {Request} request
 * @param {Object} env - Worker environment
 * @returns {{ valid: boolean, scope?: 'public'|'admin', error?: string }}
 */
export function validateApiKey(request, env) {
  const authConfig = getClientAuthConfig(env);
  if (!authConfig.enforced) {
    return { valid: true, scope: 'admin' };
  }

  // Check X-API-Key header first
  let requestKey = request.headers.get('X-API-Key');

  // Fallback: check Authorization header (Bearer token)
  if (!requestKey) {
    const authHeader = request.headers.get('Authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      requestKey = authHeader.slice(7);
    }
  }

  // Fallback: check query parameter
  if (!requestKey) {
    const url = new URL(request.url);
    requestKey = url.searchParams.get('api_key') || url.searchParams.get('key');
  }

  if (!requestKey) {
    return {
      valid: false,
      error: 'API key diperlukan. Kirim via header X-API-Key atau Authorization: Bearer <key>'
    };
  }

  const scopesToCheck = authConfig.scopes;
  for (const scope of Object.keys(scopesToCheck)) {
    const secret = scopesToCheck[scope];
    if (typeof secret !== 'string' || !secret) continue;
    if (timingSafeEqual(requestKey, secret)) {
      return { valid: true, scope };
    }
  }

  return { valid: false, error: 'API key tidak valid.' };
}

export function isAuthorizedScope(clientScope, requiredScope) {
  if (requiredScope === 'public') return clientScope === 'public' || clientScope === 'admin';
  if (requiredScope === 'admin') return clientScope === 'admin';
  return false;
}

/**
 * Simple rate limiting based on client IP.
 *
 * @param {Request} request
 * @param {Object} env - Worker environment
 * @returns {{ allowed: boolean, remaining: number, resetIn: number }}
 */
export function checkRateLimit(request, env) {
  const maxRequests = parseInt(env.RATE_LIMIT_MAX) || 60;
  const windowSeconds = parseInt(env.RATE_LIMIT_WINDOW) || 60;

  // Get client identifier (IP or fallback)
  const clientId = request.headers.get('CF-Connecting-IP') ||
                   request.headers.get('X-Forwarded-For') ||
                   'unknown';

  const now = Date.now();
  const windowMs = windowSeconds * 1000;

  // Get or create rate limit entry
  let entry = rateLimitStore.get(clientId);

  if (!entry || (now - entry.windowStart) >= windowMs) {
    // New window
    entry = {
      count: 0,
      windowStart: now
    };
  }

  entry.count++;
  rateLimitStore.set(clientId, entry);

  const remaining = Math.max(0, maxRequests - entry.count);
  const resetIn = Math.ceil((entry.windowStart + windowMs - now) / 1000);

  // Cleanup old entries periodically (every 100 entries)
  if (rateLimitStore.size > 100) {
    cleanupRateLimitStore(windowMs);
  }

  return {
    allowed: entry.count <= maxRequests,
    remaining,
    resetIn,
    limit: maxRequests
  };
}

/**
 * Create a 429 Too Many Requests response.
 *
 * @param {Object} rateLimit - Rate limit check result
 * @returns {Response}
 */
export function rateLimitResponse(rateLimit) {
  return new Response(JSON.stringify({
    success: false,
    error: {
      message: 'Terlalu banyak request. Coba lagi nanti.',
      code: 429,
      retryAfter: rateLimit.resetIn
    }
  }), {
    status: 429,
    headers: {
      'Content-Type': 'application/json',
      'Retry-After': String(rateLimit.resetIn),
      'X-RateLimit-Limit': String(rateLimit.limit),
      'X-RateLimit-Remaining': '0',
      'X-RateLimit-Reset': String(rateLimit.resetIn)
    }
  });
}

/**
 * Add rate limit headers to a response.
 *
 * @param {Response} response
 * @param {Object} rateLimit
 * @returns {Response}
 */
export function addRateLimitHeaders(response, rateLimit) {
  const newResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers)
  });

  newResponse.headers.set('X-RateLimit-Limit', String(rateLimit.limit));
  newResponse.headers.set('X-RateLimit-Remaining', String(rateLimit.remaining));
  newResponse.headers.set('X-RateLimit-Reset', String(rateLimit.resetIn));

  return newResponse;
}

// ─── Internal Helpers ───────────────────────────────────────

/**
 * Constant-time string comparison to prevent timing attacks.
 * Does NOT return early on length mismatch — always iterates
 * through the full length of `b` so execution time is constant.
 * @param {string} a - Untrusted input
 * @param {string} b - Known secret
 */
function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  // Track length mismatch without short-circuiting the loop
  let result = a.length === b.length ? 0 : 1;
  const len = b.length;
  for (let i = 0; i < len; i++) {
    // a.charCodeAt(i) returns NaN (coerced to 0) if i >= a.length
    result |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  }
  return result === 0;
}

/**
 * Remove expired entries from rate limit store.
 */
function cleanupRateLimitStore(windowMs) {
  const now = Date.now();
  for (const [key, entry] of rateLimitStore) {
    if ((now - entry.windowStart) >= windowMs) {
      rateLimitStore.delete(key);
    }
  }
}

function getClientAuthConfig(env) {
  const legacyKey = env.API_KEY;
  const publicKey = env.PUBLIC_API_KEY || env.API_KEY_PUBLIC || env.API_KEY_READ;
  const adminKey = env.ADMIN_API_KEY || env.API_KEY_ADMIN || env.API_KEY_WRITE;

  const enforced =
    (!!legacyKey && legacyKey !== 'your-secret-api-key-change-this') ||
    !!publicKey ||
    !!adminKey;

  if (!enforced) {
    return { enforced: false, scopes: {} };
  }

  if (adminKey || publicKey) {
    return {
      enforced: true,
      scopes: {
        admin: adminKey || '',
        public: publicKey || ''
      }
    };
  }

  return {
    enforced: true,
    scopes: {
      admin: legacyKey,
      public: legacyKey
    }
  };
}
