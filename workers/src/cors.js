/**
 * ============================================================
 *  cors.js — CORS Handler for Cloudflare Workers
 *  MG Invoice API Middleware
 * ============================================================
 */

/**
 * Parse allowed origins from environment variable.
 * @param {Object} env - Worker environment
 * @returns {string[]} Array of allowed origins
 */
function getAllowedOrigins(env) {
  const originsStr = env.ALLOWED_ORIGINS || '*';
  if (originsStr === '*') return ['*'];
  return originsStr.split(',').map(o => o.trim()).filter(Boolean);
}

/**
 * Check if an origin is allowed.
 * @param {string} origin - Request origin
 * @param {Object} env - Worker environment
 * @returns {boolean}
 */
export function isOriginAllowed(origin, env) {
  const allowed = getAllowedOrigins(env);
  if (allowed.includes('*')) return true;
  if (!origin) return false;
  return allowed.some(ao => {
    // Support wildcard subdomain matching
    if (ao.startsWith('*.')) {
      const domain = ao.slice(2);
      return origin.endsWith(domain) || origin === `https://${domain}` || origin === `http://${domain}`;
    }
    return ao === origin;
  });
}

/**
 * Get the Access-Control-Allow-Origin header value.
 * Returns the specific origin if allowed, or null.
 */
function getAllowOriginHeader(origin, env) {
  const allowed = getAllowedOrigins(env);
  if (allowed.includes('*')) return '*';
  if (origin && isOriginAllowed(origin, env)) return origin;
  return null;
}

/**
 * Build CORS headers for a response.
 * @param {string} origin - Request origin
 * @param {Object} env - Worker environment
 * @returns {Object} Headers object with CORS headers
 */
export function getCorsHeaders(origin, env) {
  const allowOrigin = getAllowOriginHeader(origin, env);

  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-API-Key, Authorization',
    'Access-Control-Max-Age': '86400', // 24 hours preflight cache
  };

  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
  }

  // If specific origin (not wildcard), allow credentials
  if (allowOrigin && allowOrigin !== '*') {
    headers['Access-Control-Allow-Credentials'] = 'true';
  }

  return headers;
}

/**
 * Handle CORS preflight (OPTIONS) requests.
 * @param {Request} request
 * @param {Object} env
 * @returns {Response}
 */
export function handlePreflight(request, env) {
  const origin = request.headers.get('Origin') || '';
  const corsHeaders = getCorsHeaders(origin, env);

  return new Response(null, {
    status: 204,
    headers: corsHeaders
  });
}

/**
 * Add CORS and security headers to an existing response.
 * @param {Response} response - Original response
 * @param {Request} request - Original request
 * @param {Object} env - Worker environment
 * @returns {Response} New response with CORS headers
 */
export function addCorsHeaders(response, request, env) {
  const origin = request.headers.get('Origin') || '';
  const corsHeaders = getCorsHeaders(origin, env);

  // Clone response to make headers mutable
  const newResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers)
  });

  // Add CORS headers
  Object.entries(corsHeaders).forEach(([key, value]) => {
    newResponse.headers.set(key, value);
  });

  // Add security headers
  newResponse.headers.set('X-Content-Type-Options', 'nosniff');
  newResponse.headers.set('X-Frame-Options', 'DENY');
  newResponse.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  newResponse.headers.set('X-XSS-Protection', '1; mode=block');

  return newResponse;
}
