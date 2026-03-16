# Arsitektur Full-Stack — MG Invoice

Dokumentasi lengkap tentang peran setiap komponen dalam sistem MG Invoice.

---

## Gambaran Umum

```
┌──────────────────┐     HTTPS      ┌───────────────────────┐     HTTPS      ┌──────────────────┐     API       ┌───────────────┐
│                  │ ──────────────▶ │                       │ ──────────────▶ │                  │ ───────────▶ │               │
│    FRONTEND      │                │  CLOUDFLARE WORKERS   │                │  GOOGLE APPS     │              │ GOOGLE SHEETS │
│    (Browser)     │ ◀────────────── │  (Edge Middleware)    │ ◀────────────── │  SCRIPT (API)    │ ◀─────────── │ (Database)    │
│                  │     JSON       │                       │     JSON       │                  │    Data      │               │
└──────────────────┘                └───────────────────────┘                └──────────────────┘              └───────────────┘
     index.html                      workers/src/*.js                        google-apps-script/               Spreadsheet
     js/config.js                    wrangler.jsonc                          Code.gs                           Sheet: Produk
     js/api-client.js                                                        SheetHelpers.gs                   Sheet: Orders
```

---

## 1. Google Sheets — Database

**Peran:** Menyimpan semua data aplikasi sebagai pengganti database tradisional (MySQL, PostgreSQL, dll).

### Kenapa Google Sheets?

| Kelebihan | Penjelasan |
|-----------|------------|
| **Gratis** | Tidak perlu biaya hosting database |
| **Mudah diedit** | Tim klinik bisa langsung edit data di Sheets tanpa perlu admin panel |
| **Real-time** | Perubahan data langsung terlihat di semua device |
| **Kolaborasi** | Banyak orang bisa akses sekaligus |
| **Backup otomatis** | Google otomatis backup dan version history |

### Struktur Data

#### Sheet "Produk" — Master Data Produk
Menyimpan daftar layanan/produk klinik beserta harga default.

| Kolom | Tipe | Contoh | Keterangan |
|-------|------|--------|------------|
| Kategori | Text | Perawatan Injeksi & Filler | Grup/kategori produk |
| Nama Produk | Text | Botox | Nama layanan/produk |
| Harga Default | Number | 500000 | Harga standar (bisa di-override saat order) |

#### Sheet "Orders" — Riwayat Pesanan
Menyimpan setiap pesanan yang dibuat melalui aplikasi.

| Kolom | Tipe | Contoh | Keterangan |
|-------|------|--------|------------|
| Order ID | Text | MG-20260316-4827 | ID unik otomatis |
| Timestamp | DateTime | 2026-03-16 05:00:00 | Waktu pesanan dibuat (WIB) |
| Nama Pasien | Text | Siti Aminah | Nama pemesan |
| WhatsApp | Text | 628123456789 | Nomor WA tujuan |
| Items JSON | JSON | [{"product":"Botox",...}] | Detail item pesanan |
| Total | Number | 1500000 | Total harga |
| Status | Text | completed | Status pesanan |

---

## 2. Google Apps Script (GAS) — Backend API

**Peran:** Server-side backend yang berjalan di infrastruktur Google. Menjembatani antara Cloudflare Workers dan Google Sheets.

### Kenapa Google Apps Script?

| Kelebihan | Penjelasan |
|-----------|------------|
| **Akses langsung ke Sheets** | Bisa baca/tulis Sheets tanpa API key Google terpisah |
| **Gratis** | Tidak ada biaya server (serverless, by Google) |
| **Auto-scaling** | Google yang handle server, tidak perlu manage infrastructure |
| **Deploy instant** | Deploy langsung dari editor, tanpa CI/CD |
| **Terintegrasi Google** | Bisa akses Gmail, Calendar, Drive, dll jika diperlukan |

### Apa yang Dilakukan GAS?

```
Client Request → GAS menerima → Validasi API Key → Proses Data → Baca/Tulis Sheets → Return JSON
```

1. **Menerima HTTP request** (GET/POST) dari Cloudflare Workers
2. **Validasi API key** — Memastikan request berasal dari sumber terpercaya
3. **Routing** — Menentukan aksi berdasarkan parameter `action`
4. **CRUD Operations** — Create, Read, Update, Delete data di Sheets
5. **Mengembalikan JSON response** — Format standar `{ success, data, message }`

### File-File GAS

| File | Fungsi |
|------|--------|
| `Code.gs` | **Main handler** — `doGet()` dan `doPost()` yang menerima semua request. Berisi routing, validasi, dan logic bisnis untuk setiap endpoint |
| `SheetHelpers.gs` | **CRUD utilities** — Fungsi reusable untuk membaca sheet sebagai array of objects, menambah row, update row, delete row, generate Order ID |
| `appsscript.json` | **Manifest** — Konfigurasi timezone (Jakarta), permission scope (Sheets), dan access level (anyone) |

### Daftar Endpoint GAS

| Endpoint | Method | Fungsi |
|----------|--------|--------|
| `getProducts` | GET | Ambil semua produk (filter by kategori opsional) |
| `getCategories` | GET | Ambil daftar kategori unik |
| `getOrders` | GET | Ambil riwayat pesanan (filter by status, limit) |
| `getOrderById` | GET | Ambil 1 pesanan by Order ID |
| `createOrder` | POST | Simpan pesanan baru |
| `addProduct` | POST | Tambah produk baru |
| `updateProduct` | POST | Update data produk |
| `deleteProduct` | POST | Hapus produk |
| `health` | GET | Cek status API |

---

## 3. Cloudflare Workers — Middleware (Edge Layer)

**Peran:** Lapisan perantara antara frontend dan Google Apps Script. Berjalan di edge network Cloudflare (200+ data center di seluruh dunia).

### Kenapa Cloudflare Workers?

| Kelebihan | Penjelasan |
|-----------|------------|
| **Ultra-cepat** | Berjalan di edge (dekat user), latency < 50ms |
| **Caching** | Menyimpan response di cache, mengurangi load ke GAS |
| **Security** | API key validation, rate limiting, CORS, security headers |
| **Clean REST URL** | Mengubah `?action=getProducts` menjadi `GET /api/products` |
| **Gratis** | 100,000 request/hari gratis |
| **Always on** | 99.99% uptime oleh Cloudflare |

### Apa yang Dilakukan Workers?

Setiap request melewati pipeline berikut:

```
Request masuk
    │
    ▼
┌─────────────────────┐
│ 1. CORS Handling     │  ← Izinkan cross-origin request dari frontend
│    (cors.js)         │
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ 2. Rate Limiting     │  ← Batasi 60 request/menit per IP
│    (auth.js)         │
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ 3. Authentication    │  ← Validasi API key dari header/query
│    (auth.js)         │
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ 4. Cache Check       │  ← Jika GET & ada di cache → langsung return
│    (cache.js)        │     (skip step 5-6)
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ 5. Route & Forward   │  ← Cocokkan URL → Forward ke Google Apps Script
│    (router.js)       │
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ 6. Cache Store       │  ← Simpan response GET ke cache (TTL 5 menit)
│    (cache.js)        │
└─────────┬───────────┘
          ▼
┌─────────────────────┐
│ 7. Response Headers  │  ← Tambah CORS, security, rate limit headers
│    (cors.js)         │
└─────────┴───────────┘
          ▼
     Response keluar
```

### File-File Workers

| File | Fungsi |
|------|--------|
| `src/index.js` | **Entry point** — Orchestrator utama yang menjalankan pipeline di atas secara berurutan |
| `src/router.js` | **Router** — Mencocokkan URL pattern (e.g., `GET /api/products`) ke action GAS, lalu forward request dan normalize response |
| `src/auth.js` | **Auth & Rate Limit** — Validasi API key (support header, Bearer, query param). Rate limiting 60 req/menit per IP dengan timing-safe comparison |
| `src/cache.js` | **Caching** — Menggunakan Cloudflare Cache API. Cache GET 5 menit, auto-invalidate setelah POST/PUT/DELETE |
| `src/cors.js` | **CORS & Security** — Handle preflight, configurable allowed origins, security headers (X-Frame-Options, CSP, dll) |
| `wrangler.jsonc` | **Config** — Nama worker, environment variables (GAS_URL, PUBLIC_API_KEY, ADMIN_API_KEY, GAS_API_KEY, EDGE_SIGNING_SECRET, origins, cache TTL) |
| `package.json` | **Dependencies** — Wrangler CLI untuk dev & deploy |

### URL Mapping (Router)

Workers mengubah REST URL menjadi GAS action:

| Client Request | Workers Forward ke GAS |
|---------------|----------------------|
| `GET /api/products` | `GET ?action=getProducts` |
| `GET /api/products?category=Laser` | `GET ?action=getProducts&category=Laser` |
| `GET /api/categories` | `GET ?action=getCategories` |
| `POST /api/orders` | `POST {action: "createOrder", ...}` |
| `GET /api/orders/MG-20260316-4827` | `GET ?action=getOrderById&orderId=MG-20260316-4827` |

---

## 4. Frontend — User Interface

**Peran:** Tampilan yang digunakan oleh staff klinik untuk membuat pesanan pasien.

### Kenapa Static HTML + Vanilla JS?

| Kelebihan | Penjelasan |
|-----------|------------|
| **Ringan** | Tidak butuh framework berat (React, Vue, dll) |
| **Cepat load** | Satu file HTML, langsung render |
| **Simple deploy** | Upload file, selesai |
| **Offline capable** | Ada fallback data jika API tidak tersedia |

### Apa yang Dilakukan Frontend?

1. **Memuat data produk** dari API (via Cloudflare Workers) saat halaman dibuka
2. **Menampilkan form** pilih kategori → produk → harga → jumlah
3. **Mengelola keranjang** — tambah, hapus, hitung total
4. **Menyimpan pesanan** ke Google Sheets via API saat submit
5. **Mengirim ke WhatsApp** — Generate pesan otomatis dan buka WhatsApp
6. **Fallback offline** — Jika API tidak bisa diakses, gunakan data produk yang ter-hardcode

### File-File Frontend

| File | Fungsi |
|------|--------|
| `index.html` | **Halaman utama** — Form order dengan UI modern. Memuat produk dari API, menampilkan loading/error states, dan keranjang belanja |
| `js/config.js` | **Konfigurasi** — API URL, API key, cache TTL, feature flags. Satu file ini yang perlu diubah saat deploy |
| `js/api-client.js` | **API Client** — Class `ApiClient` yang handle semua komunikasi HTTP. Fitur: retry otomatis (3x dengan exponential backoff), client-side caching, error handling, rate limit awareness |

### Flow Penggunaan

```
1. Staff buka halaman → Data produk dimuat dari API
2. Pilih Kategori → Dropdown produk ter-populate
3. Pilih Produk → Harga default otomatis terisi
4. Set jumlah → Klik "Tambah ke Keranjang"
5. (Ulangi 2-4 untuk produk lain)
6. Isi Nama Pasien & WhatsApp
7. Klik "Kirim Pesanan ke WhatsApp"
   ├── Pesanan disimpan ke Google Sheets (Order ID di-generate)
   └── WhatsApp terbuka dengan pesan pesanan lengkap
```

---

## 5. Alur Data (End-to-End)

### Membaca Produk (saat halaman dibuka)

```
Browser                  Cloudflare Workers              Google Apps Script         Google Sheets
   │                           │                              │                         │
   │  GET /api/products        │                              │                         │
   │ ─────────────────────────▶│                              │                         │
   │                           │  Cek cache ──▶ MISS          │                         │
   │                           │                              │                         │
   │                           │  GET ?action=getProducts     │                         │
   │                           │ ────────────────────────────▶│                         │
   │                           │                              │  Baca sheet "Produk"    │
   │                           │                              │ ───────────────────────▶│
   │                           │                              │◀─────── data rows ──────│
   │                           │                              │                         │
   │                           │◀──── JSON { products[] } ────│                         │
   │                           │                              │                         │
   │                           │  Simpan ke cache (5 min)     │                         │
   │                           │                              │                         │
   │◀─── JSON { products[] } ──│                              │                         │
   │                           │                              │                         │
   │  Render dropdown          │                              │                         │
```

### Membuat Pesanan (saat klik submit)

```
Browser                  Cloudflare Workers              Google Apps Script         Google Sheets
   │                           │                              │                         │
   │  POST /api/orders         │                              │                         │
   │  { namaPasien, items }    │                              │                         │
   │ ─────────────────────────▶│                              │                         │
   │                           │  Auth ✓  Rate Limit ✓        │                         │
   │                           │                              │                         │
   │                           │  POST { action:createOrder } │                         │
   │                           │ ────────────────────────────▶│                         │
   │                           │                              │  Generate Order ID      │
   │                           │                              │  Tulis ke "Orders"      │
   │                           │                              │ ───────────────────────▶│
   │                           │                              │◀─────── OK ─────────────│
   │                           │                              │                         │
   │                           │◀── { orderId: MG-xxx } ──────│                         │
   │                           │                              │                         │
   │                           │  Invalidate cache /orders    │                         │
   │                           │                              │                         │
   │◀── { orderId: MG-xxx } ───│                              │                         │
   │                           │                              │                         │
   │  Buka WhatsApp            │                              │                         │
```

---

## 6. Keamanan

| Layer | Mekanisme | Lokasi |
|-------|-----------|--------|
| **Authentication** | API key via header `X-API-Key` + timing-safe compare | Workers `auth.js` + GAS `Code.gs` |
| **Authorization** | Scope `public/admin` per endpoint/action | Workers `index.js`/`router.js` + GAS `Code.gs` |
| **Edge Signature** | HMAC signature Worker → GAS untuk mencegah tampering scope | Workers `router.js` + GAS `Code.gs` |
| **Rate Limiting** | 60 request/menit per IP address | Workers `auth.js` |
| **CORS** | Hanya origin yang di-whitelist yang bisa akses | Workers `cors.js` |
| **Security Headers** | X-Frame-Options, X-Content-Type-Options, XSS Protection | Workers `cors.js` |
| **Input Validation** | Validasi required fields dan tipe data | GAS `Code.gs` |
| **Error Masking** | Error detail internal tidak di-expose ke client | Workers `index.js` |
