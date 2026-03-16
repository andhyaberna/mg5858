# Prosedur Testing Keamanan

Dokumen ini memverifikasi layer keamanan: CORS, security headers, rate limit, auth + authorization scopes, dan validasi input (GAS).

## 1. Unit Test (Workers)

Jalankan dari folder `workers/`:

```bash
npm install
npm test
```

Test mencakup:
- Validasi API key untuk scope `public/admin`
- Route scope mapping

File test: [security.test.mjs](file:///d:/MG%20INVOICE/workers/test/security.test.mjs)

## 2. Test Lokal (Workers Dev)

Jalankan Workers secara lokal:

```bash
cd workers
npm install
npm run dev
```

Lalu uji endpoint dengan `curl` (atau Postman).

### 2.1 CORS Preflight

```bash
curl -i -X OPTIONS "http://127.0.0.1:8787/api/products" ^
  -H "Origin: http://localhost:8080" ^
  -H "Access-Control-Request-Method: GET"
```

Ekspektasi:
- Status `204`
- Ada `Access-Control-Allow-Origin` (jika origin di-whitelist)

### 2.2 Security Headers

```bash
curl -i "http://127.0.0.1:8787/api/health" -H "X-API-Key: <PUBLIC_API_KEY>"
```

Ekspektasi header:
- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Strict-Transport-Security: ...`

### 2.3 Auth (401 jika salah/tidak ada key)

```bash
curl -i "http://127.0.0.1:8787/api/products"
```

Ekspektasi:
- Status `401`
- Body JSON `success=false`

### 2.4 Authorization (403 untuk endpoint admin)

```bash
curl -i "http://127.0.0.1:8787/api/orders" -H "X-API-Key: <PUBLIC_API_KEY>"
```

Ekspektasi:
- Status `403`

### 2.5 Rate Limiting (429)

Kirim > 60 request/menit dari IP yang sama:

```bash
for /L %i in (1,1,70) do curl -s -o NUL -w "%{http_code}\n" "http://127.0.0.1:8787/api/health" -H "X-API-Key: <PUBLIC_API_KEY>"
```

Ekspektasi:
- Sebagian request mulai mendapat `429`
- Header `X-RateLimit-*` dan `Retry-After`

## 3. Test Backend (Google Apps Script)

### 3.1 Smoke Test di Apps Script Editor

Jalankan fungsi:
- [testEndpoints](file:///d:/MG%20INVOICE/google-apps-script/Code.gs#L584-L657)

Catatan:
- Jika `EDGE_SIGNING_SECRET` diset, `testEndpoints` tetap berjalan karena membuat signature internal.
- Pastikan Script Properties sudah diisi:
  - `SPREADSHEET_ID`
  - `GAS_API_KEY` (atau `API_KEY`)
  - `EDGE_SIGNING_SECRET` (opsional, tapi disarankan)

### 3.2 Validasi Input (Negative Tests)

Uji `createOrder` dengan payload invalid:
- `whatsapp` format salah → 400
- `items` bukan array → 400
- `total` tidak sesuai item → 400

Cara uji:
- via Worker endpoint `POST /api/orders`
- atau via Apps Script editor memanggil `doPost(...)` dengan body invalid

## 4. Security Regression Checklist

- CORS:
  - Origin di luar allowlist tidak mendapat `Access-Control-Allow-Origin`
  - Request dengan `Origin` tidak diizinkan menghasilkan `403`
- Auth:
  - Tanpa API key → 401
  - Key salah → 401
- Authorization:
  - `PUBLIC_API_KEY` tidak bisa akses endpoint admin → 403
  - `ADMIN_API_KEY` bisa akses endpoint admin → 200
- Headers:
  - Security headers ada pada semua respons API
- Rate limit:
  - Melebihi threshold → 429 + `Retry-After`
- GAS:
  - Tidak ada error internal yang bocor ke client (error masking)
  - Sanitasi mencegah formula injection untuk text yang ditulis ke Sheets
