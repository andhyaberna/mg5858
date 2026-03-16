/**
 * ============================================================
 *  index.js — Main Entry Point for Cloudflare Workers
 *  MG Invoice API Middleware
 * ============================================================
 *
 *  Orchestrates the request pipeline:
 *  1. CORS preflight handling
 *  2. Rate limiting
 *  3. Authentication (API key)
 *  4. Cache check (GET requests)
 *  5. Route matching & forwarding to Google Apps Script
 *  6. Cache store (GET responses)
 *  7. CORS + security headers on response
 * ============================================================
 */

import { handlePreflight, addCorsHeaders, isOriginAllowed } from './cors.js';
import { validateApiKey, isAuthorizedScope, checkRateLimit, rateLimitResponse, addRateLimitHeaders } from './auth.js';
import { getCachedResponse, setCachedResponse } from './cache.js';
import { matchRoute, forwardToGAS, getRouteList } from './router.js';

export default {
  /**
   * Main fetch handler — all requests enter here.
   *
   * @param {Request} request
   * @param {Object} env - Environment bindings
   * @param {Object} ctx - Execution context
   * @returns {Response}
   */
  async fetch(request, env, ctx) {
    try {
      // ── Step 1: Handle CORS Preflight ──────────────────
      if (request.method === 'OPTIONS') {
        return handlePreflight(request, env);
      }

      const origin = request.headers.get('Origin');
      if (origin && !isOriginAllowed(origin, env)) {
        const forbidden = new Response(JSON.stringify({
          success: false,
          error: { message: 'Origin tidak diizinkan.', code: 403 }
        }), { status: 403, headers: { 'Content-Type': 'application/json' } });
        return addCorsHeaders(forbidden, request, env);
      }

      // ── Step 2: Rate Limiting ──────────────────────────
      const rateLimit = checkRateLimit(request, env);
      if (!rateLimit.allowed) {
        const rlResponse = rateLimitResponse(rateLimit);
        return addCorsHeaders(rlResponse, request, env);
      }

      // ── Step 3: API Root — Show available endpoints ────
      const url = new URL(request.url);
      if (url.pathname === '/api' || url.pathname === '/api/') {
        const auth = validateApiKey(request, env);
        if (!auth.valid) {
          const authResponse = new Response(JSON.stringify({
            success: false,
            error: { message: auth.error, code: 401 }
          }), { status: 401, headers: { 'Content-Type': 'application/json' } });
          return addCorsHeaders(authResponse, request, env);
        }

        const infoResponse = new Response(JSON.stringify({
          success: true,
          message: 'MG Invoice API v1.0',
          endpoints: getRouteList(),
          documentation: '/docs/API.md'
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
        const withRl = addRateLimitHeaders(infoResponse, rateLimit);
        return addCorsHeaders(withRl, request, env);
      }

      // ── Step 4: Route Matching ─────────────────────────
      const routeMatch = matchRoute(request);

      if (!routeMatch) {
        const notFoundResponse = new Response(JSON.stringify({
          success: false,
          error: {
            message: `Endpoint ${request.method} ${url.pathname} tidak ditemukan.`,
            code: 404,
            hint: 'Kunjungi /api untuk melihat daftar endpoint yang tersedia.'
          }
        }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' }
        });
        return addCorsHeaders(notFoundResponse, request, env);
      }

      // ── Step 5: Authentication + Authorization ─────────
      const auth = validateApiKey(request, env);
      if (!auth.valid) {
        const authResponse = new Response(JSON.stringify({
          success: false,
          error: { message: auth.error, code: 401 }
        }), { status: 401, headers: { 'Content-Type': 'application/json' } });
        return addCorsHeaders(authResponse, request, env);
      }

      const requiredScope = routeMatch.route.requiredScope || 'public';
      if (!isAuthorizedScope(auth.scope, requiredScope)) {
        const denied = new Response(JSON.stringify({
          success: false,
          error: { message: 'Akses ditolak.', code: 403 }
        }), { status: 403, headers: { 'Content-Type': 'application/json' } });
        const withRl = addRateLimitHeaders(denied, rateLimit);
        return addCorsHeaders(withRl, request, env);
      }

      // ── Step 6: Cache Check (GET only) ─────────────────
      if (request.method === 'GET') {
        const cachedResponse = await getCachedResponse(request, env);
        if (cachedResponse) {
          const withRl = addRateLimitHeaders(cachedResponse, rateLimit);
          return addCorsHeaders(withRl, request, env);
        }
      }

      // ── Step 7: Forward to Google Apps Script ──────────
      let response = await forwardToGAS(request, env, routeMatch, auth);

      // ── Step 8: Cache Store (GET only) ─────────────────
      if (request.method === 'GET' && response.status === 200) {
        response = await setCachedResponse(request, response, env);
      }

      // ── Step 9: Add Rate Limit & CORS Headers ─────────
      const withRl = addRateLimitHeaders(response, rateLimit);
      return addCorsHeaders(withRl, request, env);

    } catch (err) {
      // ── Global Error Boundary ──────────────────────────
      console.error('Worker unhandled error:', err.message, err.stack);

      const errorResponse = new Response(JSON.stringify({
        success: false,
        error: {
          message: 'Internal server error. Silakan coba lagi.',
          code: 500
        }
      }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });

      return addCorsHeaders(errorResponse, request, env);
    }
  }
};
