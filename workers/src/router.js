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
    description: 'Get all products (optionally filter by ?category=...)'
  },
  {
    method: 'POST',
    pattern: /^\/api\/products\/?$/,
    gasAction: 'addProduct',
    gasMethod: 'POST',
    description: 'Add a new product',
    invalidates: ['/api/products', '/api/categories']
  },
  {
    method: 'PUT',
    pattern: /^\/api\/products\/?$/,
    gasAction: 'updateProduct',
    gasMethod: 'POST',
    description: 'Update an existing product',
    invalidates: ['/api/products', '/api/categories']
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/products\/?$/,
    gasAction: 'deleteProduct',
    gasMethod: 'POST',
    description: 'Delete a product',
    invalidates: ['/api/products', '/api/categories']
  },

  // Categories
  {
    method: 'GET',
    pattern: /^\/api\/categories\/?$/,
    gasAction: 'getCategories',
    gasMethod: 'GET',
    description: 'Get all unique categories'
  },

  // Orders
  {
    method: 'GET',
    pattern: /^\/api\/orders\/?$/,
    gasAction: 'getOrders',
    gasMethod: 'GET',
    description: 'Get all orders (filter by ?status=... , ?limit=...)'
  },
  {
    method: 'GET',
    pattern: /^\/api\/orders\/([A-Za-z0-9\-]+)\/?$/,
    gasAction: 'getOrderById',
    gasMethod: 'GET',
    paramName: 'orderId',
    description: 'Get a specific order by ID'
  },
  {
    method: 'POST',
    pattern: /^\/api\/orders\/?$/,
    gasAction: 'createOrder',
    gasMethod: 'POST',
    description: 'Create a new order',
    invalidates: ['/api/orders']
  },

  // Health check
  {
    method: 'GET',
    pattern: /^\/api\/health\/?$/,
    gasAction: 'health',
    gasMethod: 'GET',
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
 * @returns {Response}
 */
export async function forwardToGAS(request, env, routeMatch) {
  const { route, params } = routeMatch;
  const gasUrl = env.GAS_URL;
  const gasApiKey = env.API_KEY;

  if (!gasUrl || gasUrl.includes('YOUR_DEPLOYMENT_ID')) {
    return errorResponse(
      'Google Apps Script URL belum dikonfigurasi. Set GAS_URL di wrangler.jsonc.',
      503
    );
  }

  try {
    let gasResponse;

    if (route.gasMethod === 'GET') {
      gasResponse = await forwardGasGet(request, gasUrl, gasApiKey, route, params);
    } else {
      gasResponse = await forwardGasPost(request, gasUrl, gasApiKey, route, params);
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
async function forwardGasGet(request, gasUrl, apiKey, route, params) {
  const clientUrl = new URL(request.url);
  const targetUrl = new URL(gasUrl);

  // Set action
  targetUrl.searchParams.set('action', route.gasAction);

  // Forward API key
  if (apiKey) {
    targetUrl.searchParams.set('key', apiKey);
  }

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
async function forwardGasPost(request, gasUrl, apiKey, route, params) {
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

  const response = await fetch(targetUrl.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'User-Agent': 'MG-Invoice-Workers/1.0'
    },
    body: JSON.stringify(body),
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
