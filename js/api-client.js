/**
 * ============================================================
 *  api-client.js — API Communication Layer
 *  MG Invoice (Form Pesanan Klinik)
 * ============================================================
 *
 *  Handles all HTTP communication with the Cloudflare Workers
 *  middleware API. Includes retry logic, error handling,
 *  client-side caching, and request logging.
 * ============================================================
 */

class ApiClient {
  constructor(config) {
    this.baseUrl = config.API_BASE_URL.replace(/\/+$/, '');
    this.apiKey = config.API_KEY;
    this.maxRetries = config.MAX_RETRIES || 3;
    this.retryDelayBase = config.RETRY_DELAY_BASE || 1000;
    this.cacheTtl = config.CLIENT_CACHE_TTL || 300000;
    this.debug = config.DEBUG_MODE || false;

    // Simple in-memory cache
    this._cache = new Map();
  }

  // ─── Public Methods ─────────────────────────────────────

  /**
   * Fetch all products (optionally filtered by category).
   * @param {string} [category] - Category filter
   * @returns {Promise<Object[]>} Array of product objects
   */
  async getProducts(category) {
    const params = category ? `?category=${encodeURIComponent(category)}` : '';
    const response = await this._get(`/api/products${params}`);
    return response.data || [];
  }

  /**
   * Fetch all unique categories.
   * @returns {Promise<string[]>} Array of category names
   */
  async getCategories() {
    const response = await this._get('/api/categories');
    return response.data || [];
  }

  /**
   * Fetch order history.
   * @param {Object} [filters] - { status?, limit? }
   * @returns {Promise<Object[]>} Array of order objects
   */
  async getOrders(filters = {}) {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.limit) params.set('limit', String(filters.limit));

    const queryStr = params.toString() ? `?${params.toString()}` : '';
    const response = await this._get(`/api/orders${queryStr}`);
    return response.data || [];
  }

  /**
   * Fetch a single order by ID.
   * @param {string} orderId
   * @returns {Promise<Object>} Order object
   */
  async getOrderById(orderId) {
    const response = await this._get(`/api/orders/${encodeURIComponent(orderId)}`);
    return response.data || null;
  }

  /**
   * Create a new order.
   * @param {Object} orderData - { namaPasien, whatsapp, items, total }
   * @returns {Promise<Object>} Created order info { orderId, rowNumber, timestamp }
   */
  async createOrder(orderData) {
    const response = await this._post('/api/orders', orderData);

    // Invalidate client-side cache for orders
    this._invalidateCache('/api/orders');

    return response.data || response;
  }

  /**
   * Check API health.
   * @returns {Promise<Object>} Health status
   */
  async healthCheck() {
    const response = await this._get('/api/health');
    return response.data || response;
  }

  // ─── Core HTTP Methods ──────────────────────────────────

  /**
   * Perform a GET request with caching and retries.
   */
  async _get(path) {
    // Check client-side cache first
    const cached = this._getCached(path);
    if (cached) {
      this._log('Cache HIT:', path);
      return cached;
    }

    this._log('Cache MISS:', path);
    const response = await this._request('GET', path);

    // Cache successful GET responses
    if (response && response.success !== false) {
      this._setCache(path, response);
    }

    return response;
  }

  /**
   * Perform a POST request with retries (no caching).
   */
  async _post(path, body) {
    return this._request('POST', path, body);
  }

  /**
   * Core request method with retry logic and error handling.
   */
  async _request(method, path, body = null) {
    const url = `${this.baseUrl}${path}`;

    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };

    // Add API key
    if (this.apiKey) {
      headers['X-API-Key'] = this.apiKey;
    }

    const options = {
      method,
      headers,
      mode: 'cors',
    };

    if (body && (method === 'POST' || method === 'PUT')) {
      options.body = JSON.stringify(body);
    }

    let lastError = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        this._log(`${method} ${path} (attempt ${attempt + 1}/${this.maxRetries + 1})`);

        const response = await fetch(url, options);
        const data = await response.json();

        // Log rate limit info
        const remaining = response.headers.get('X-RateLimit-Remaining');
        if (remaining !== null) {
          this._log(`Rate limit remaining: ${remaining}`);
        }

        // Check for HTTP errors
        if (!response.ok) {
          const errorMsg = (data.error && data.error.message) || `HTTP ${response.status}`;

          // Don't retry on client errors (4xx), except 429 (rate limit)
          if (response.status >= 400 && response.status < 500 && response.status !== 429) {
            throw new ApiError(errorMsg, response.status, data);
          }

          // 429: Wait for Retry-After duration
          if (response.status === 429) {
            const retryAfter = parseInt(response.headers.get('Retry-After')) || 5;
            this._log(`Rate limited. Waiting ${retryAfter}s...`);
            await this._sleep(retryAfter * 1000);
            continue;
          }

          throw new ApiError(errorMsg, response.status, data);
        }

        return data;

      } catch (err) {
        lastError = err;

        // Don't retry on client errors
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
          throw err;
        }

        // Exponential backoff for retries
        if (attempt < this.maxRetries) {
          const delay = this.retryDelayBase * Math.pow(2, attempt);
          this._log(`Retry in ${delay}ms...`);
          await this._sleep(delay);
        }
      }
    }

    // All retries exhausted
    throw lastError || new ApiError('Request gagal setelah beberapa percobaan.', 0);
  }

  // ─── Client-Side Cache ──────────────────────────────────

  _getCached(key) {
    const entry = this._cache.get(key);
    if (!entry) return null;

    const age = Date.now() - entry.timestamp;
    if (age > this.cacheTtl) {
      this._cache.delete(key);
      return null;
    }

    return entry.data;
  }

  _setCache(key, data) {
    this._cache.set(key, {
      data,
      timestamp: Date.now()
    });
  }

  _invalidateCache(keyPrefix) {
    for (const key of this._cache.keys()) {
      if (key.startsWith(keyPrefix)) {
        this._cache.delete(key);
      }
    }
  }

  /**
   * Clear all client-side cache.
   */
  clearCache() {
    this._cache.clear();
    this._log('Client cache cleared');
  }

  // ─── Utilities ──────────────────────────────────────────

  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  _log(...args) {
    if (this.debug) {
      console.log('[ApiClient]', ...args);
    }
  }
}

/**
 * Custom error class for API errors.
 */
class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status || 0;
    this.data = data || null;
  }
}

// ─── Initialize Global API Client ──────────────────────────

// Will be available as window.apiClient
const apiClient = new ApiClient(APP_CONFIG);
