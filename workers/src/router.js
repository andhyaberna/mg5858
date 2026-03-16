/**
 * ============================================================
 *  router.js — RESTful Router for Cloudflare Workers
 *  MG Invoice API Middleware
 * ============================================================
 *
 *  Maps clean REST endpoints to Google Apps Script actions.
 *  Handles request transformation and response normalization.
 * ============================================================
 */

import { invalidateCache } from './cache.js';

// ─── Route Definitions ──────────────────────────────────────

/**
 * Route table mapping: [method, pathPattern] → GAS action config
 */
const ROUTES = [
  // Products
  {
    method: 'GET',
    pattern: /^\/api\/products\/?$/,
    gasAction: 'getProducts',
    gasMethod: 'GET',
    requiredScope: 'public',
    description: 'Get all products (optionally filter by ?category=...)'
  },
  {
    method: 'POST',
    pattern: /^\/api\/products\/?$/,
    gasAction: 'addProduct',
    gasMethod: 'POST',
    requiredScope: 'admin',
    description: 'Add a new product',
    invalidates: ['/api/products', '/api/categories']
  },
  {
    method: 'PUT',
    pattern: /^\/api\/products\/?$/,
    gasAction: 'updateProduct',
    gasMethod: 'POST',
    requiredScope: 'admin',
    description: 'Update an existing product',
    invalidates: ['/api/products', '/api/categories']
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/products\/?$/,
    gasAction: 'deleteProduct',
    gasMethod: 'POST',
    requiredScope: 'admin',
    description: 'Delete a product',
    invalidates: ['/api/products', '/api/categories']
  },

  // Categories
  {
    method: 'GET',
    pattern: /^\/api\/categories\/?$/,
    gasAction: 'getCategories',
    gasMethod: 'GET',
    requiredScope: 'public',
    description: 'Get all unique categories'
  },

  // Orders
  {
    method: 'GET',
    pattern: /^\/api\/orders\/?$/,
    gasAction: 'getOrders',
    gasMethod: 'GET',
    requiredScope: 'admin',
    description: 'Get all orders (filter by ?status=... , ?limit=...)'
  },
  {
    method: 'GET',
    pattern: /^\/api\/orders\/([A-Za-z0-9\-]+)\/?$/,
    gasAction: 'getOrderById',
    gasMethod: 'GET',
    paramName: 'orderId',
    requiredScope: 'admin',
    description: 'Get a specific order by ID'
  },
  {
    method: 'POST',
    pattern: /^\/api\/orders\/?$/,
    gasAction: 'createOrder',
    gasMethod: 'POST',
    requiredScope: 'public',
    description: 'Create a new order',
    invalidates: ['/api/orders']
  },

  // Health check
  {
    method: 'GET',
    pattern: /^\/api\/health\/?$/,
    gasAction: 'health',
    gasMethod: 'GET',
    requiredScope: 'public',
    description: 'API health check'
  }
];

// ─── Router ─────────────────────────────────────────────────

/**
 * Match a request to a route definition.
 *
 * @param {Request} request
 * @returns {{ route: Object, params: Object }|null}
 */
export function matchRoute(request) {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const path = url.pathname;

  for (const route of ROUTES) {
    if (route.method !== method) continue;

    const match = path.match(route.pattern);
    if (match) {
      const params = {};
      if (route.paramName && match[1]) {
        params[route.paramName] = match[1];
      }
      return { route, params };
    }
  }

  return null;
}

/**
 * Forward a matched request to Google Apps Script.
 *
 * @param {Request} request - Original client request
 * @param {Object} env - Worker environment
 * @param {Object} routeMatch - Result from matchRoute()
 * @param {{ scope?: 'public'|'admin' }} auth - Authentication result from validateApiKey()
 * @returns {Response}
 */
export async function forwardToGAS(request, env, routeMatch, auth) {
  const { route, params } = routeMatch;
  const gasUrl = env.GAS_URL;
  const gasApiKey = env.GAS_API_KEY || env.API_KEY;
  const scope = (auth && auth.scope) || 'public';

  if (!gasUrl || gasUrl.includes('YOUR_DEPLOYMENT_ID')) {
    return errorResponse(
      'Google Apps Script URL belum dikonfigurasi. Set GAS_URL di wrangler.jsonc.',
      503
    );
  }

  try {
    let gasResponse;

    if (route.gasMethod === 'GET') {
      gasResponse = await forwardGasGet(request, env, gasUrl, gasApiKey, route, params, scope);
    } else {
      gasResponse = await forwardGasPost(request, env, gasUrl, gasApiKey, route, params, scope);
    }

    // Invalidate cache after mutation operations
    if (route.invalidates && route.invalidates.length > 0) {
      // Fire and forget — don't block the response
      invalidateCache(route.invalidates, request, env).catch(() => {});
    }

    return gasResponse;

  } catch (err) {
    // Log full detail internally, JANGAN expose ke client
    console.error(`GAS forward error (${route.gasAction}):`, err.message, err.stack);

    // Differentiate between network errors and other errors
    if (err.name === 'TypeError' || err.message.includes('fetch') || err.message.includes('network')) {
      return errorResponse('Google Apps Script tidak dapat dijangkau. Coba lagi nanti.', 502);
    }

    return errorResponse('Internal server error. Silakan coba lagi.', 500);
  }
}

/**
 * Forward a GET request to Google Apps Script.
 */
async function forwardGasGet(request, env, gasUrl, apiKey, route, params, scope) {
  const clientUrl = new URL(request.url);
  const targetUrl = new URL(gasUrl);

  // Set action
  targetUrl.searchParams.set('action', route.gasAction);

  // Forward API key
  if (apiKey) {
    targetUrl.searchParams.set('key', apiKey);
  }

  await addEdgeSignatureParams(env, targetUrl, 'GET', route.gasAction, scope, '');

  // Forward route params (e.g., orderId)
  Object.entries(params).forEach(([key, value]) => {
    targetUrl.searchParams.set(key, value);
  });

  // Forward relevant query params from client
  const forwardParams = ['category', 'status', 'limit', 'offset'];
  forwardParams.forEach(param => {
    const val = clientUrl.searchParams.get(param);
    if (val) targetUrl.searchParams.set(param, val);
  });

  const response = await fetch(targetUrl.toString(), {
    method: 'GET',
    headers: {
      'Accept': 'application/json',
      'User-Agent': 'MG-Invoice-Workers/1.0'
    },
    redirect: 'follow'
  });

  return normalizeGasResponse(response);
}

/**
 * Forward a POST request to Google Apps Script.
 */
async function forwardGasPost(request, env, gasUrl, apiKey, route, params, scope) {
  const targetUrl = new URL(gasUrl);

  // Set API key as query param for GAS
  if (apiKey) {
    targetUrl.searchParams.set('key', apiKey);
  }

  // Build POST body
  let body = {};
  try {
    const contentType = request.headers.get('Content-Type') || '';
    if (contentType.includes('application/json')) {
      body = await request.json();
    } else {
      // Try to parse as JSON anyway
      const text = await request.text();
      if (text) body = JSON.parse(text);
    }
  } catch (e) {
    return errorResponse('Request body bukan JSON yang valid.', 400);
  }

  // Inject action into body
  body.action = route.gasAction;

  // Inject route params into body
  Object.entries(params).forEach(([key, value]) => {
    body[key] = value;
  });

  const bodyToSend = JSON.stringify(body);
  const maxBytes = parseInt(env.MAX_BODY_BYTES) || 102400;
  if (bodyToSend.length > maxBytes) {
    return errorResponse('Request body terlalu besar.', 413);
  }

  await addEdgeSignatureParams(env, targetUrl, 'POST', route.gasAction, scope, bodyToSend);

  const response = await fetch(targetUrl.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'User-Agent': 'MG-Invoice-Workers/1.0'
    },
    body: bodyToSend,
    redirect: 'follow'
  });

  return normalizeGasResponse(response);
}

/**
 * Normalize Google Apps Script response.
 * GAS always returns 200, so we need to parse the body
 * and set proper HTTP status codes.
 */
async function normalizeGasResponse(gasResponse) {
  let data;
  const text = await gasResponse.text();

  try {
    data = JSON.parse(text);
  } catch (e) {
    // GAS returned non-JSON (error page, redirect, etc.)
    return errorResponse('Response dari Google Apps Script tidak valid.', 502);
  }

  // Map GAS response to proper HTTP status
  let status = 200;
  if (data.success === false) {
    status = (data.error && data.error.code) || 500;
  }

  return new Response(JSON.stringify(data), {
    status: status,
    headers: {
      'Content-Type': 'application/json'
    }
  });
}

/**
 * Generate a list of all available API routes.
 * Used for the API root endpoint.
 */
export function getRouteList() {
  return ROUTES.map(r => ({
    method: r.method,
    path: r.pattern.source
      .replace(/^\^/, '')
      .replace(/\\\//g, '/')
      .replace(/\$/, '')
      .replace(/\(\[.*?\]\+\)/, ':id')
      .replace(/\/?$/, ''),
    description: r.description
  }));
}

// ─── Helper ─────────────────────────────────────────────────

/**
 * Create a standard error response.
 */
function errorResponse(message, status) {
  return new Response(JSON.stringify({
    success: false,
    error: {
      message,
      code: status
    }
  }), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

async function addEdgeSignatureParams(env, targetUrl, method, action, scope, bodyString) {
  const secret = env.EDGE_SIGNING_SECRET;
  if (!secret) {
    targetUrl.searchParams.set('scope', scope);
    return;
  }

  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = await randomNonce();
  const bodyHash = bodyString ? await sha256Base64(bodyString) : '';
  const payload = `${ts}.${nonce}.${method}.${action}.${scope}.${bodyHash}`;
  const sig = await hmacSha256Base64(String(secret), payload);

  targetUrl.searchParams.set('scope', scope);
  targetUrl.searchParams.set('ts', ts);
  targetUrl.searchParams.set('nonce', nonce);
  targetUrl.searchParams.set('sig', sig);
}

async function randomNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function sha256Base64(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

async function hmacSha256Base64(secret, message) {
  const keyData = new TextEncoder().encode(secret);
  const key = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return base64UrlEncode(new Uint8Array(sig));
}

function base64UrlEncode(bytes) {
  let base64;
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    base64 = btoa(binary);
  } else {
    base64 = Buffer.from(bytes).toString('base64');
  }
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
