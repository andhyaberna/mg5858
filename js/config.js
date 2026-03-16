/**
 * ============================================================
 *  config.js — Frontend Configuration
 *  MG Invoice (Form Pesanan Klinik)
 * ============================================================
 *
 *  Configure the API endpoint and client settings.
 *  Update API_BASE_URL to your Cloudflare Workers URL
 *  after deployment.
 * ============================================================
 */

const APP_CONFIG = {
  // ── API Settings ──────────────────────────────────────
  // Change this to your deployed Cloudflare Workers URL
  // e.g., 'https://mg-invoice-api.your-subdomain.workers.dev'
  API_BASE_URL: 'https://mg-invoice-api.your-subdomain.workers.dev',

  // API Key — gunakan PUBLIC_API_KEY (scope public). Jangan taruh ADMIN_API_KEY di frontend.
  API_KEY: 'your-secret-api-key-change-this',

  // ── Cache Settings ────────────────────────────────────
  // Client-side cache duration in milliseconds (5 minutes)
  CLIENT_CACHE_TTL: 5 * 60 * 1000,

  // ── Retry Settings ────────────────────────────────────
  MAX_RETRIES: 3,
  RETRY_DELAY_BASE: 1000, // Base delay in ms (exponential backoff)

  // ── Feature Flags ─────────────────────────────────────
  SAVE_TO_SHEETS: true,         // Save orders to Google Sheets
  USE_API_FOR_PRODUCTS: true,   // Load products from API (false = use hardcoded)
  DEBUG_MODE: false,            // Enable console logging

  // ── App Info ──────────────────────────────────────────
  APP_NAME: 'MG Invoice',
  APP_VERSION: '1.0.0'
};

// Freeze config to prevent accidental mutation
Object.freeze(APP_CONFIG);
