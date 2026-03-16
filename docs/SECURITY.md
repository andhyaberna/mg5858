# Arsitektur Keamanan (Defense in Depth)

Blueprint ini mengikuti pola berlapis seperti pada gambar referensi: Edge Network (Cloudflare) → Authentication Layer → Backend Core (Google Apps Script) → Data Store (Google Sheets).

## 1. Edge Network (Cloudflare Workers)

### 1.1 CORS (Origin Allowlist)

- Implementasi: [cors.js](file:///d:/MG%20INVOICE/workers/src/cors.js#L13-L75), [addCorsHeaders](file:///d:/MG%20INVOICE/workers/src/cors.js#L100-L135)
- Perilaku:
  - Origin hanya diizinkan jika ada di `ALLOWED_ORIGINS`.
  - Preflight `OPTIONS` ditangani di [handlePreflight](file:///d:/MG%20INVOICE/workers/src/cors.js#L83-L91).

Konfigurasi:
- `ALLOWED_ORIGINS`: daftar origin dipisah koma (contoh: `https://app.example.com,http://localhost:8080`)

### 1.2 Security Headers

- Implementasi: [addCorsHeaders](file:///d:/MG%20INVOICE/workers/src/cors.js#L116-L133)
- Header yang ditambahkan:
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `X-XSS-Protection: 1; mode=block`
  - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
  - `Permissions-Policy: geolocation=(), camera=(), microphone=(), payment=()`
  - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`
  - `Vary: Origin`

### 1.3 Rate Limiting (60 request/menit per IP)

- Implementasi: [checkRateLimit](file:///d:/MG%20INVOICE/workers/src/auth.js#L73-L113), [rateLimitResponse](file:///d:/MG%20INVOICE/workers/src/auth.js#L121-L139)
- Default:
  - `RATE_LIMIT_MAX=60`
  - `RATE_LIMIT_WINDOW=60` (detik)
- Header respons:
  - `X-RateLimit-Limit`
  - `X-RateLimit-Remaining`
  - `X-RateLimit-Reset`
  - `Retry-After` (jika 429)

Catatan:
- Implementasi saat ini menggunakan in-memory per-isolate. Untuk kontrol yang lebih ketat lintas edge instance, gunakan Cloudflare Rate Limiting Rules / WAF atau Durable Objects.

### 1.4 Firewall / WAF (Konfigurasi Cloudflare)

Rekomendasi rule (di Cloudflare Dashboard):
- **WAF Managed Rules**: ON.
- **Bot Fight Mode**: ON (opsional).
- **Firewall Rules**:
  - Allow hanya path `^/api/` (block path lain bila Worker hanya untuk API).
  - Block metode selain `GET,POST,PUT,DELETE,OPTIONS`.
  - Block user-agent mencurigakan / high threat score (opsional).
  - Geo/IP allowlist untuk akses admin (opsional).
- **Rate Limiting Rules**:
  - Enforce 60 rpm per IP untuk `/api/*`.

## 2. Authentication Layer (API Key + Timing-Safe Compare)

### 2.1 API Key Validation (X-API-Key)

- Implementasi: [validateApiKey](file:///d:/MG%20INVOICE/workers/src/auth.js#L23-L64)
- Header utama: `X-API-Key: <key>`
- Fallback: `Authorization: Bearer <key>` atau `?api_key=` / `?key=` (defense-in-depth / kompatibilitas tooling).

### 2.2 Timing-Safe Compare

- Implementasi: [timingSafeEqual](file:///d:/MG%20INVOICE/workers/src/auth.js#L171-L181), [timingSafeEqual (GAS)](file:///d:/MG%20INVOICE/google-apps-script/Code.gs#L59-L69)
- Tujuan: mencegah timing attack saat membandingkan secret.

### 2.3 Authorization (Access Control Scopes)

Sistem memakai 2 scope:
- `public`: operasi “kiosk/front-office”
- `admin`: operasi sensitif / back-office

Pemetaan scope per endpoint:
- `public`:
  - `GET /api/products`, `GET /api/categories`
  - `POST /api/orders`
  - `GET /api/health`
- `admin`:
  - `GET /api/orders`, `GET /api/orders/:id`
  - `POST/PUT/DELETE /api/products`

Implementasi:
- Worker: [ROUTES.requiredScope](file:///d:/MG%20INVOICE/workers/src/router.js#L19-L95), [isAuthorizedScope](file:///d:/MG%20INVOICE/workers/src/auth.js#L66-L72), enforcement di [index.js](file:///d:/MG%20INVOICE/workers/src/index.js#L78-L109)
- GAS: enforcement scope per action di [getRequiredScopeForAction](file:///d:/MG%20INVOICE/google-apps-script/Code.gs#L74-L99)

Konfigurasi keys:
- `PUBLIC_API_KEY`: key untuk scope `public`
- `ADMIN_API_KEY`: key untuk scope `admin`
- Legacy (kompatibilitas): `API_KEY` akan berlaku sebagai `public+admin` bila `PUBLIC_API_KEY/ADMIN_API_KEY` tidak diset

## 3. Secure Communication Protocols

- Client ↔ Worker: HTTPS (Cloudflare) + HSTS via `Strict-Transport-Security`.
- Worker ↔ Google Apps Script: HTTPS (Google).
- Pastikan hosting frontend juga HTTPS.

## 4. Backend Core (Google Apps Script)

### 4.1 Input Validation (Sebelum Menyentuh Sheets)

- Implementasi utama:
  - Create order: [handleCreateOrder](file:///d:/MG%20INVOICE/google-apps-script/Code.gs#L298-L467)
  - Validasi required fields: [validateRequired](file:///d:/MG%20INVOICE/google-apps-script/SheetHelpers.gs#L220-L241)
  - Sanitasi & normalisasi:
    - [sanitizeText](file:///d:/MG%20INVOICE/google-apps-script/Code.gs#L539-L547)
    - [normalizeWhatsApp](file:///d:/MG%20INVOICE/google-apps-script/Code.gs#L565-L576)
    - Formula injection defense untuk data yang ditulis ke sheet: [sanitizeSheetText](file:///d:/MG%20INVOICE/google-apps-script/Code.gs#L549-L557)

### 4.2 Backend Authentication (Inter-service)

- GAS memvalidasi parameter `key` terhadap Script Properties:
  - `GAS_API_KEY` (disarankan) atau fallback `API_KEY`
- Implementasi: [validateApiKey](file:///d:/MG%20INVOICE/google-apps-script/Code.gs#L39-L50)

### 4.3 Signed Edge Context (Tamper Protection)

Jika `EDGE_SIGNING_SECRET` di-set pada GAS Script Properties dan Worker env, setiap request Worker → GAS membawa signature:
- Params: `scope`, `ts`, `nonce`, `sig`
- Payload: `ts.nonce.method.action.scope.bodyHash`
- Implementasi:
  - Worker: [addEdgeSignatureParams](file:///d:/MG%20INVOICE/workers/src/router.js#L350-L379)
  - GAS: [verifyEdgeSignature](file:///d:/MG%20INVOICE/google-apps-script/Code.gs#L101-L155)

Tujuan:
- Mencegah pemalsuan `scope` oleh client dan memperkuat boundary Worker → GAS.

### 4.4 Error Masking

- Worker memiliki global error boundary yang tidak mengekspose stack trace ke client: [index.js](file:///d:/MG%20INVOICE/workers/src/index.js#L117-L133)
- GAS logging internal tetap ada via `Logger.log`, namun respons ke client diproteksi: [doGet/doPost](file:///d:/MG%20INVOICE/google-apps-script/Code.gs#L109-L190)

## 5. Encryption Data

- In-transit: TLS (HTTPS) end-to-end.
- At-rest:
  - Cloudflare cache/storage mengikuti enkripsi at-rest Cloudflare.
  - Google Sheets mengikuti enkripsi at-rest Google.
- Aplikasi ini meminimalkan kebutuhan enkripsi aplikasi (no custom key management di client). Untuk field sangat sensitif, pertimbangkan pseudonymization atau pemisahan data PII.

## 6. OWASP Top 10 (Mapping)

- A01 Broken Access Control: scope `public/admin` + route-based enforcement (Worker & GAS).
- A02 Cryptographic Failures: HTTPS + HSTS, secrets tidak hardcode (gunakan secrets/properties).
- A03 Injection: input validation + sanitasi, mitigasi formula injection ke Sheets.
- A04 Insecure Design: defense-in-depth, boundary signing Worker → GAS.
- A05 Security Misconfiguration: CORS allowlist, security headers, rekomendasi WAF rules.
- A07 Identification & Authentication Failures: API key auth + timing-safe compare.
- A09 Security Logging & Monitoring Failures: rekomendasi monitoring via Cloudflare Analytics & GAS Executions.
- A10 SSRF: Worker hanya forward ke `GAS_URL` fixed (tidak dari input user).

## 7. GDPR (Checklist Praktis)

- Data minimization: simpan hanya data yang diperlukan (Nama, WhatsApp, items, total).
- Purpose limitation: jelaskan tujuan pemrosesan (pembuatan invoice/pesanan).
- Retention: tetapkan kebijakan retensi (mis. hapus/anonimkan Orders > N bulan).
- Access control: endpoint `orders` dikunci admin.
- Breach response: gunakan Cloudflare logs + GAS executions untuk audit insiden.
- Subject rights: siapkan prosedur untuk export/delete data berdasarkan WhatsApp/Order ID.
