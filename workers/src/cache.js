/**
 * ============================================================
 *  cache.js — Caching Layer for Cloudflare Workers
 *  MG Invoice API Middleware
 * ============================================================
 *
 *  Uses the Cloudflare Cache API to cache GET responses
 *  and reduce load on Google Apps Script backend.
 * ============================================================
 */

/**
 * Try to serve a cached response.
 *
 * @param {Request} request
 * @param {Object} env
 * @returns {Response|null} Cached response or null
 */
export async function getCachedResponse(request, env) {
  // Only cache GET requests
  if (request.method !== 'GET') return null;

  try {
    const cache = caches.default;
    const cacheKey = buildCacheKey(request);
    const cachedResponse = await cache.match(cacheKey);

    if (cachedResponse) {
      // Clone and add cache indicator header
      const response = new Response(cachedResponse.body, {
        status: cachedResponse.status,
        statusText: cachedResponse.statusText,
        headers: new Headers(cachedResponse.headers)
      });
      response.headers.set('X-Cache', 'HIT');
      response.headers.set('X-Cache-Age', getCacheAge(cachedResponse));
      return response;
    }
  } catch (err) {
    // Cache errors should not break the request
    console.error('Cache read error:', err.message);
  }

  return null;
}

/**
 * Store a response in the cache.
 *
 * @param {Request} request - Original request
 * @param {Response} response - Response to cache
 * @param {Object} env - Worker environment
 * @returns {Response} Response with cache headers
 */
export async function setCachedResponse(request, response, env) {
  // Only cache successful GET responses
  if (request.method !== 'GET' || response.status !== 200) {
    return response;
  }

  const ttl = parseInt(env.CACHE_TTL) || 300; // Default 5 minutes

  try {
    const cache = caches.default;
    const cacheKey = buildCacheKey(request);

    // Clone the response for caching (response body can only be read once)
    const responseToCache = new Response(response.clone().body, {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers(response.headers)
    });

    // Set cache control headers
    responseToCache.headers.set('Cache-Control', `public, max-age=${ttl}`);
    responseToCache.headers.set('X-Cache-TTL', String(ttl));
    responseToCache.headers.set('X-Cached-At', new Date().toISOString());

    // Store in cache (non-blocking, we don't await this)
    await cache.put(cacheKey, responseToCache);

  } catch (err) {
    console.error('Cache write error:', err.message);
  }

  // Return original response with cache MISS header
  const finalResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers)
  });
  finalResponse.headers.set('X-Cache', 'MISS');

  return finalResponse;
}

/**
 * Invalidate (purge) cached entries for specific paths.
 * Called after POST/PUT/DELETE operations that modify data.
 *
 * @param {string[]} paths - URL paths to invalidate (e.g., ['/api/products', '/api/categories'])
 * @param {Request} request - Original request (for building cache keys)
 * @param {Object} env
 */
export async function invalidateCache(paths, request, env) {
  try {
    const cache = caches.default;
    const url = new URL(request.url);

    for (const path of paths) {
      const cacheUrl = new URL(path, url.origin);
      const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });
      await cache.delete(cacheKey);
    }
  } catch (err) {
    console.error('Cache invalidation error:', err.message);
  }
}

// ─── Internal Helpers ───────────────────────────────────────

/**
 * Build a normalized cache key from a request.
 * Strips auth-related query params so cache is shared.
 */
function buildCacheKey(request) {
  const url = new URL(request.url);

  // Remove auth params from cache key (they shouldn't affect cached content)
  url.searchParams.delete('key');
  url.searchParams.delete('api_key');

  // Sort params for consistent cache keys
  url.searchParams.sort();

  return new Request(url.toString(), {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json'
    }
  });
}

/**
 * Calculate approximate cache age from headers.
 */
function getCacheAge(response) {
  const cachedAt = response.headers.get('X-Cached-At');
  if (!cachedAt) return 'unknown';

  const ageMs = Date.now() - new Date(cachedAt).getTime();
  return `${Math.round(ageMs / 1000)}s`;
}
