import assert from 'node:assert/strict';

import { validateApiKey, isAuthorizedScope } from '../src/auth.js';
import { matchRoute } from '../src/router.js';

function req(url, { method = 'GET', headers = {} } = {}) {
  return new Request(url, { method, headers: new Headers(headers) });
}

function testAuthScopes() {
  const env = {
    PUBLIC_API_KEY: 'pub-123',
    ADMIN_API_KEY: 'adm-456'
  };

  const okPublic = validateApiKey(req('https://example.com/api/products', { headers: { 'X-API-Key': 'pub-123' } }), env);
  assert.equal(okPublic.valid, true);
  assert.equal(okPublic.scope, 'public');

  const okAdmin = validateApiKey(req('https://example.com/api/orders', { headers: { 'X-API-Key': 'adm-456' } }), env);
  assert.equal(okAdmin.valid, true);
  assert.equal(okAdmin.scope, 'admin');

  const bad = validateApiKey(req('https://example.com/api/products', { headers: { 'X-API-Key': 'nope' } }), env);
  assert.equal(bad.valid, false);

  assert.equal(isAuthorizedScope('public', 'public'), true);
  assert.equal(isAuthorizedScope('public', 'admin'), false);
  assert.equal(isAuthorizedScope('admin', 'public'), true);
  assert.equal(isAuthorizedScope('admin', 'admin'), true);
}

function testRouteScopes() {
  const r1 = matchRoute(req('https://example.com/api/products', { method: 'GET' }));
  assert.ok(r1);
  assert.equal(r1.route.requiredScope, 'public');

  const r2 = matchRoute(req('https://example.com/api/orders', { method: 'GET' }));
  assert.ok(r2);
  assert.equal(r2.route.requiredScope, 'admin');

  const r3 = matchRoute(req('https://example.com/api/orders', { method: 'POST' }));
  assert.ok(r3);
  assert.equal(r3.route.requiredScope, 'public');

  const r4 = matchRoute(req('https://example.com/api/products', { method: 'DELETE' }));
  assert.ok(r4);
  assert.equal(r4.route.requiredScope, 'admin');
}

testAuthScopes();
testRouteScopes();

console.log('OK');
