/**
 * ============================================================
 *  Code.gs — Main API Handler for MG Invoice
 *  Google Apps Script Web App
 * ============================================================
 *
 *  RESTful API endpoints served via doGet() and doPost().
 *  Uses SheetHelpers.gs for all Sheets CRUD operations.
 *
 *  SETUP:
 *  1. Set Script Properties:
 *     - SPREADSHEET_ID: Your Google Sheets file ID
 *     - API_KEY: Secret key for authentication
 *
 *  2. Google Sheets structure required:
 *     Sheet "Produk":  Kategori | Nama Produk | Harga Default
 *     Sheet "Orders":  Order ID | Timestamp | Nama Pasien | WhatsApp |
 *                      Items JSON | Total | Status
 *
 *  3. Deploy as Web App:
 *     Deploy → New deployment → Web app
 *     Execute as: Me | Access: Anyone
 * ============================================================
 */

// ─── Sheet Names (Constants) ────────────────────────────────

const SHEET_PRODUK = 'Produk';
const SHEET_ORDERS = 'Orders';

// ─── API Key Validation ─────────────────────────────────────

/**
 * Validate the API key from request parameters.
 * Uses constant-time comparison to prevent timing attacks.
 * @param {Object} e - Event object from doGet/doPost
 * @returns {boolean} true if valid
 */
function validateApiKey(e) {
  const props = PropertiesService.getScriptProperties();
  const validKey = props.getProperty('GAS_API_KEY') || props.getProperty('API_KEY');

  // If no API_KEY is set in properties, skip validation (dev mode)
  if (!validKey) {
    return true;
  }

  const requestKey = (e.parameter && e.parameter.key) || '';
  return timingSafeEqual(requestKey, validKey);
}

/**
 * Constant-time string comparison to prevent timing attacks.
 * Always iterates through the full length of `b` regardless of early mismatch.
 * @param {string} a - Untrusted input
 * @param {string} b - Known secret
 * @returns {boolean}
 */
function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  // Pad `a` to length of `b` to avoid length-based timing leak.
  // We compare against `b` length so the loop count is always constant.
  let result = a.length === b.length ? 0 : 1;
  const len = b.length;
  for (let i = 0; i < len; i++) {
    result |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  }
  return result === 0;
}

function getScopeFromRequest(e) {
  return (e.parameter && e.parameter.scope) ? String(e.parameter.scope) : '';
}

function isScopeAllowed(requestScope, requiredScope) {
  if (requiredScope === 'public') return requestScope === 'public' || requestScope === 'admin';
  if (requiredScope === 'admin') return requestScope === 'admin';
  return false;
}

function getRequiredScopeForAction(action) {
  switch (action) {
    case 'getProducts':
    case 'getCategories':
    case 'createOrder':
    case 'health':
      return 'public';
    case 'getOrders':
    case 'getOrderById':
    case 'addProduct':
    case 'updateProduct':
    case 'deleteProduct':
      return 'admin';
    default:
      return 'admin';
  }
}

function verifyEdgeSignature(e, method, action, bodyString) {
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty('EDGE_SIGNING_SECRET');
  if (!secret) {
    return { ok: true };
  }

  const ts = (e.parameter && e.parameter.ts) ? String(e.parameter.ts) : '';
  const nonce = (e.parameter && e.parameter.nonce) ? String(e.parameter.nonce) : '';
  const sig = (e.parameter && e.parameter.sig) ? String(e.parameter.sig) : '';
  const scope = getScopeFromRequest(e);

  if (!ts || !nonce || !sig || !scope) {
    return { ok: false, error: 'Signature diperlukan.', code: 401 };
  }

  const tsNum = parseInt(ts, 10);
  if (!tsNum || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return { ok: false, error: 'Signature kadaluarsa.', code: 401 };
  }

  const bodyHash = bodyString ? sha256Base64Url(bodyString) : '';
  const payload = `${ts}.${nonce}.${method}.${action}.${scope}.${bodyHash}`;
  const expectedSig = hmacSha256Base64Url(secret, payload);

  if (!timingSafeEqual(sig, expectedSig)) {
    return { ok: false, error: 'Signature tidak valid.', code: 401 };
  }

  return { ok: true, scope };
}

function sha256Base64Url(str) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8);
  return base64UrlEncode(bytes);
}

function hmacSha256Base64Url(secret, message) {
  const sigBytes = Utilities.computeHmacSha256Signature(message, secret, Utilities.Charset.UTF_8);
  return base64UrlEncode(sigBytes);
}

function base64UrlEncode(bytes) {
  const base64 = Utilities.base64Encode(bytes);
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

// ─── Response Helpers ───────────────────────────────────────

/**
 * Create a JSON success response.
 */
function jsonSuccess(data, message) {
  return ContentService
    .createTextOutput(JSON.stringify({
      success: true,
      message: message || 'OK',
      data: data,
      timestamp: getJakartaTimestamp()
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Create a JSON error response.
 */
function jsonError(message, code) {
  return ContentService
    .createTextOutput(JSON.stringify({
      success: false,
      error: {
        message: message || 'Terjadi kesalahan',
        code: code || 500
      },
      timestamp: getJakartaTimestamp()
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

// ─── GET Handler ────────────────────────────────────────────

/**
 * Handle all GET requests.
 * @param {Object} e - Event object with parameter and parameters
 */
function doGet(e) {
  try {
    // Validate API Key
    if (!validateApiKey(e)) {
      return jsonError('API key tidak valid.', 401);
    }

    const action = (e.parameter && e.parameter.action) || '';
    const sigCheck = verifyEdgeSignature(e, 'GET', action, '');
    if (!sigCheck.ok) {
      return jsonError(sigCheck.error, sigCheck.code);
    }

    const scope = sigCheck.scope || getScopeFromRequest(e);
    const requiredScope = getRequiredScopeForAction(action);
    if (!isScopeAllowed(scope, requiredScope)) {
      return jsonError('Akses ditolak.', 403);
    }

    switch (action) {
      case 'getProducts':
        return handleGetProducts(e);

      case 'getCategories':
        return handleGetCategories(e);

      case 'getOrders':
        return handleGetOrders(e);

      case 'getOrderById':
        return handleGetOrderById(e);

      case 'health':
        return jsonSuccess({ status: 'healthy', version: '1.0.0' }, 'API is running');

      default:
        return jsonError(`Action "${action}" tidak dikenali. Available: getProducts, getCategories, getOrders, getOrderById, health`, 400);
    }

  } catch (error) {
    Logger.log('doGet Error: ' + error.message + '\n' + error.stack);
    return jsonError('Internal server error. Silakan coba lagi.', 500);
  }
}

// ─── POST Handler ───────────────────────────────────────────

/**
 * Handle all POST requests.
 * @param {Object} e - Event object with postData
 */
function doPost(e) {
  try {
    // Validate API Key
    if (!validateApiKey(e)) {
      return jsonError('API key tidak valid.', 401);
    }

    // Parse POST body
    let body = {};
    let rawBody = '';
    if (e.postData && e.postData.contents) {
      try {
        rawBody = e.postData.contents;
        body = JSON.parse(rawBody);
      } catch (parseErr) {
        return jsonError('Request body bukan JSON yang valid.', 400);
      }
    }

    const action = body.action || (e.parameter && e.parameter.action) || '';
    const sigCheck = verifyEdgeSignature(e, 'POST', action, rawBody || JSON.stringify(body || {}));
    if (!sigCheck.ok) {
      return jsonError(sigCheck.error, sigCheck.code);
    }

    const scope = sigCheck.scope || getScopeFromRequest(e);
    const requiredScope = getRequiredScopeForAction(action);
    if (!isScopeAllowed(scope, requiredScope)) {
      return jsonError('Akses ditolak.', 403);
    }

    switch (action) {
      case 'createOrder':
        return handleCreateOrder(body);

      case 'updateProduct':
        return handleUpdateProduct(body);

      case 'addProduct':
        return handleAddProduct(body);

      case 'deleteProduct':
        return handleDeleteProduct(body);

      default:
        return jsonError(`Action "${action}" tidak dikenali. Available: createOrder, updateProduct, addProduct, deleteProduct`, 400);
    }

  } catch (error) {
    Logger.log('doPost Error: ' + error.message + '\n' + error.stack);
    return jsonError('Internal server error. Silakan coba lagi.', 500);
  }
}

// ─── GET Action Handlers ────────────────────────────────────

/**
 * Get all products, optionally filtered by category.
 */
function handleGetProducts(e) {
  const category = (e.parameter && e.parameter.category) || '';

  let products;
  if (category) {
    products = findRows(SHEET_PRODUK, 'Kategori', category);
  } else {
    products = getSheetData(SHEET_PRODUK);
  }

  // Clean up internal fields
  products = products.map(p => ({
    kategori: p['Kategori'] || '',
    nama: p['Nama Produk'] || '',
    harga: parseFloat(p['Harga Default']) || 0
  }));

  return jsonSuccess(products, `${products.length} produk ditemukan`);
}

/**
 * Get unique list of categories.
 */
function handleGetCategories(e) {
  const categories = getUniqueColumnValues(SHEET_PRODUK, 'Kategori');
  return jsonSuccess(categories, `${categories.length} kategori ditemukan`);
}

/**
 * Get all orders, optionally filtered by date or status.
 */
function handleGetOrders(e) {
  const status = (e.parameter && e.parameter.status) || '';
  const limit = parseInt(e.parameter && e.parameter.limit) || 50;

  let orders;
  if (status) {
    orders = findRows(SHEET_ORDERS, 'Status', status);
  } else {
    orders = getSheetData(SHEET_ORDERS);
  }

  // Sort by timestamp descending (newest first)
  orders.sort((a, b) => {
    const dateA = new Date(a['Timestamp'] || 0);
    const dateB = new Date(b['Timestamp'] || 0);
    return dateB - dateA;
  });

  // Apply limit
  orders = orders.slice(0, limit);

  // Map to clean response format
  orders = orders.map(o => ({
    orderId: o['Order ID'] || '',
    timestamp: o['Timestamp'] || '',
    namaPasien: o['Nama Pasien'] || '',
    whatsapp: o['WhatsApp'] || '',
    items: safeJsonParse(o['Items JSON']),
    total: parseFloat(o['Total']) || 0,
    status: o['Status'] || 'pending'
  }));

  return jsonSuccess(orders, `${orders.length} pesanan ditemukan`);
}

/**
 * Get a single order by its Order ID.
 */
function handleGetOrderById(e) {
  const orderId = (e.parameter && e.parameter.orderId) || '';

  if (!orderId) {
    return jsonError('Parameter orderId wajib diisi.', 400);
  }

  const matches = findRows(SHEET_ORDERS, 'Order ID', orderId);

  if (matches.length === 0) {
    return jsonError(`Pesanan dengan ID "${orderId}" tidak ditemukan.`, 404);
  }

  const o = matches[0];
  const order = {
    orderId: o['Order ID'] || '',
    timestamp: o['Timestamp'] || '',
    namaPasien: o['Nama Pasien'] || '',
    whatsapp: o['WhatsApp'] || '',
    items: safeJsonParse(o['Items JSON']),
    total: parseFloat(o['Total']) || 0,
    status: o['Status'] || 'pending'
  };

  return jsonSuccess(order, 'Pesanan ditemukan');
}

// ─── POST Action Handlers ───────────────────────────────────

/**
 * Create a new order and save to Google Sheets.
 */
function handleCreateOrder(body) {
  // Validate required fields
  const validationError = validateRequired(body, ['namaPasien', 'whatsapp', 'items', 'total']);
  if (validationError) {
    return jsonError(validationError, 400);
  }

  // Sanitize & validate namaPasien
  const namaPasien = sanitizeText(String(body.namaPasien).trim(), 100);
  if (!namaPasien) {
    return jsonError('Nama pasien tidak boleh kosong.', 400);
  }

  // Validate & normalize WhatsApp number (E.164 without '+': 62xxxxxxxxxx)
  const whatsapp = normalizeWhatsApp(String(body.whatsapp).trim());
  if (!whatsapp) {
    return jsonError('Nomor WhatsApp tidak valid. Gunakan format: 628xxxxxxxxxx atau 08xxxxxxxxxx.', 400);
  }

  // Validate items is an array
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return jsonError('Items harus berupa array dan tidak boleh kosong.', 400);
  }

  // Max items per order (prevent oversized payloads)
  if (body.items.length > 50) {
    return jsonError('Maksimal 50 item per pesanan.', 400);
  }

  // Validate each item
  let computedTotal = 0;
  for (let i = 0; i < body.items.length; i++) {
    const item = body.items[i];
    if (!item.product || item.price === undefined || !item.qty) {
      return jsonError(`Item ke-${i + 1} tidak valid. Harus memiliki product, price, dan qty.`, 400);
    }
    const price = parseFloat(item.price);
    const qty = parseInt(item.qty);
    if (isNaN(price) || price < 0) {
      return jsonError(`Item ke-${i + 1}: price tidak valid.`, 400);
    }
    if (isNaN(qty) || qty < 1 || qty > 999) {
      return jsonError(`Item ke-${i + 1}: qty tidak valid (1–999).`, 400);
    }
    computedTotal += price * qty;
  }

  // Verify total is consistent (allow small rounding tolerance)
  const submittedTotal = parseFloat(body.total) || 0;
  if (Math.abs(submittedTotal - computedTotal) > 1) {
    return jsonError('Total tidak sesuai dengan jumlah item.', 400);
  }

  const orderId = generateOrderId();

  const orderData = {
    'Order ID': orderId,
    'Timestamp': getJakartaTimestamp(),
    'Nama Pasien': namaPasien,
    'WhatsApp': whatsapp,
    'Items JSON': JSON.stringify(body.items),
    'Total': computedTotal,
    'Status': 'completed'
  };

  const rowNum = appendRow(SHEET_ORDERS, orderData);

  return jsonSuccess({
    orderId: orderId,
    rowNumber: rowNum,
    timestamp: orderData['Timestamp']
  }, 'Pesanan berhasil disimpan');
}

/**
 * Update an existing product's price or name.
 */
function handleUpdateProduct(body) {
  const validationError = validateRequired(body, ['rowIndex']);
  if (validationError) {
    return jsonError(validationError, 400);
  }

  const updateData = {};
  if (body.kategori !== undefined) updateData['Kategori'] = sanitizeSheetText(String(body.kategori).trim(), 100);
  if (body.nama !== undefined) updateData['Nama Produk'] = sanitizeSheetText(String(body.nama).trim(), 150);
  if (body.harga !== undefined) updateData['Harga Default'] = normalizeMoney(body.harga);

  if (Object.keys(updateData).length === 0) {
    return jsonError('Tidak ada data yang akan di-update. Kirim kategori, nama, atau harga.', 400);
  }

  updateRow(SHEET_PRODUK, parseInt(body.rowIndex), updateData);

  return jsonSuccess({ rowIndex: body.rowIndex }, 'Produk berhasil diupdate');
}

/**
 * Add a new product to the Produk sheet.
 */
function handleAddProduct(body) {
  const validationError = validateRequired(body, ['kategori', 'nama']);
  if (validationError) {
    return jsonError(validationError, 400);
  }

  const productData = {
    'Kategori': sanitizeSheetText(String(body.kategori).trim(), 100),
    'Nama Produk': sanitizeSheetText(String(body.nama).trim(), 150),
    'Harga Default': normalizeMoney(body.harga)
  };

  const rowNum = appendRow(SHEET_PRODUK, productData);

  return jsonSuccess({ rowNumber: rowNum }, 'Produk berhasil ditambahkan');
}

/**
 * Delete a product by row index.
 */
function handleDeleteProduct(body) {
  const validationError = validateRequired(body, ['rowIndex']);
  if (validationError) {
    return jsonError(validationError, 400);
  }

  deleteRow(SHEET_PRODUK, parseInt(body.rowIndex));

  return jsonSuccess({ deleted: true }, 'Produk berhasil dihapus');
}

// ─── Utility ────────────────────────────────────────────────

/**
 * Safely parse a JSON string. Returns empty array on failure.
 */
function safeJsonParse(str) {
  try {
    return JSON.parse(str);
  } catch (e) {
    return [];
  }
}

function sanitizeText(input, maxLen) {
  if (input === null || input === undefined) return '';
  const s = String(input)
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  return maxLen ? s.slice(0, maxLen) : s;
}

function sanitizeSheetText(input, maxLen) {
  const s = sanitizeText(input, maxLen);
  if (!s) return '';
  const first = s[0];
  if (first === '=' || first === '+' || first === '-' || first === '@') {
    return `'${s}`;
  }
  return s;
}

function normalizeMoney(value) {
  const num = parseFloat(value);
  if (isNaN(num) || num < 0 || num > 1000000000) return 0;
  return Math.round(num);
}

function normalizeWhatsApp(input) {
  const raw = sanitizeText(input, 25).replace(/[^\d+]/g, '');
  if (!raw) return '';

  let digits = raw;
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('08')) digits = '62' + digits.slice(1);
  if (digits.startsWith('8')) digits = '62' + digits;

  if (!/^62\d{8,14}$/.test(digits)) return '';
  return digits;
}

// ─── Test Function ──────────────────────────────────────────

/**
 * Run this in the Apps Script editor to verify setup.
 * Run → testEndpoints
 */
function testEndpoints() {
  Logger.log('=== Testing MG Invoice API ===');
  const props = PropertiesService.getScriptProperties();
  const gasKey = props.getProperty('GAS_API_KEY') || props.getProperty('API_KEY') || '';
  const signingSecret = props.getProperty('EDGE_SIGNING_SECRET') || '';

  function buildParams(method, action, scope, bodyString) {
    const p = { action: action, key: gasKey, scope: scope };
    if (!signingSecret) return p;

    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = Utilities.getUuid().replace(/-/g, '').slice(0, 32);
    const bodyHash = bodyString ? sha256Base64Url(bodyString) : '';
    const payload = `${ts}.${nonce}.${method}.${action}.${scope}.${bodyHash}`;
    const sig = hmacSha256Base64Url(signingSecret, payload);

    p.ts = ts;
    p.nonce = nonce;
    p.sig = sig;
    return p;
  }

  // Test 1: Health check
  const healthResult = doGet({ parameter: buildParams('GET', 'health', 'public', '') });
  Logger.log('Health: ' + healthResult.getContent());

  // Test 2: Get categories
  const catResult = doGet({ parameter: buildParams('GET', 'getCategories', 'public', '') });
  Logger.log('Categories: ' + catResult.getContent());

  // Test 3: Get products
  const prodResult = doGet({ parameter: buildParams('GET', 'getProducts', 'public', '') });
  Logger.log('Products: ' + prodResult.getContent());

  // Test 4: Get orders
  const orderResult = doGet({ parameter: buildParams('GET', 'getOrders', 'admin', '') });
  Logger.log('Orders: ' + orderResult.getContent());

  // Test 5: Create order
  const createBody = JSON.stringify({
    action: 'createOrder',
    namaPasien: '[TEST] Pasien Uji Coba',
    whatsapp: '628123456789',
    items: [
      { product: 'Botox', category: 'Perawatan Injeksi', price: 500000, qty: 1, subtotal: 500000 }
    ],
    total: 500000
  });
  const createResult = doPost({
    parameter: buildParams('POST', 'createOrder', 'public', createBody),
    postData: {
      contents: createBody
    }
  });
  Logger.log('Create Order: ' + createResult.getContent());

  Logger.log('=== Tests Complete ===');
}
