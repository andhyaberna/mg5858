# Setup Guide — MG Invoice Full-Stack

Panduan lengkap untuk setup seluruh komponen MG Invoice: Google Sheets, Google Apps Script, Cloudflare Workers, dan Frontend.

---

## Prasyarat

- Akun Google (untuk Sheets + Apps Script)
- Akun Cloudflare (free tier cukup)
- Node.js ≥ 18 + npm (untuk Wrangler CLI)
- Text editor (VS Code recommended)

---

## 1. Setup Google Sheets (Database)

### Buat Spreadsheet Baru

1. Buka [Google Sheets](https://sheets.google.com) → **Blank spreadsheet**
2. Rename menjadi **"MG Invoice Database"**
3. Copy **Spreadsheet ID** dari URL:
   ```
   https://docs.google.com/spreadsheets/d/[SPREADSHEET_ID]/edit
   ```

### Sheet "Produk" (Tab 1)

Buat sheet dengan nama **`Produk`** dan header di Row 1:

| Kategori | Nama Produk | Harga Default |
|----------|-------------|---------------|
| Perawatan Injeksi & Filler (Suntikan) | Botox | 500000 |
| Perawatan Injeksi & Filler (Suntikan) | Collagen Stimulator | 750000 |
| Laser & IPL | IPL Hair Removal | 300000 |
| ... | ... | ... |

> [!TIP]
> Isi semua produk yang ada di klinik. Kolom **Harga Default** akan otomatis ter-isi di form saat pasien memilih produk.

### Sheet "Orders" (Tab 2)

Buat sheet baru (tab kedua) dengan nama **`Orders`** dan header:

| Order ID | Timestamp | Nama Pasien | WhatsApp | Items JSON | Total | Status |
|----------|-----------|-------------|----------|------------|-------|--------|

> [!NOTE]
> Header harus **persis** seperti di atas (case-sensitive). Biarkan kosong — data akan terisi otomatis dari aplikasi.

---

## 2. Setup Google Apps Script (Backend API)

### Buat Project

1. Buka spreadsheet → **Extensions → Apps Script**
2. Ini akan membuat project yang ter-bind ke spreadsheet

### Copy Script Files

1. **Hapus** isi `Code.gs` default
2. Copy-paste isi dari `google-apps-script/Code.gs`
3. Klik **+** (New file) → Script → Nama: `SheetHelpers`
4. Copy-paste isi dari `google-apps-script/SheetHelpers.gs`

### Set Script Properties

1. Di Apps Script editor → ⚙️ **Project settings**
2. Scroll ke **Script properties** → **Add property**

| Property | Value |
|----------|-------|
| `SPREADSHEET_ID` | ID spreadsheet Anda |
| `GAS_API_KEY` | Key inter-service (Workers → GAS). Contoh: `mginv-gas-2024-...` |
| `EDGE_SIGNING_SECRET` | Secret HMAC untuk signature (disarankan). Contoh: `mginv-edge-2024-...` |

> [!CAUTION]
> Jangan share key/secret ke publik. Gunakan kombinasi huruf, angka, dan simbol yang kuat.

### Test Endpoints

1. Di Apps Script editor → Pilih fungsi `testEndpoints` dari dropdown
2. Klik **▶ Run**
3. Lihat output di **Execution log** (View → Execution log)
4. Pastikan semua endpoint membalas tanpa error

### Deploy sebagai Web App

1. Klik **Deploy → New deployment**
2. Type: **Web app**
3. Description: `MG Invoice API v1.0`
4. Execute as: **Me**
5. Who has access: **Anyone**
6. Klik **Deploy**
7. Copy **Web app URL** (format: `https://script.google.com/macros/s/XXXX/exec`)

> [!IMPORTANT]
> Simpan URL ini — akan digunakan di konfigurasi Cloudflare Workers.

---

## 3. Setup Cloudflare Workers (Middleware)

### Install Wrangler CLI

```bash
npm install -g wrangler
wrangler login   # Login ke akun Cloudflare
```

### Konfigurasi Workers

1. Buka `workers/wrangler.jsonc`
2. Update environment variables:

```jsonc
{
  "vars": {
    "GAS_URL": "https://script.google.com/macros/s/YOUR_ACTUAL_DEPLOYMENT_ID/exec",
    "GAS_API_KEY": "mginv-gas-2024-...",       // Harus sama dengan GAS Script Properties (GAS_API_KEY)
    "PUBLIC_API_KEY": "mginv-public-2024-...", // Boleh ditaruh di frontend (scope public)
    "ADMIN_API_KEY": "mginv-admin-2024-...",   // Jangan taruh di frontend (scope admin)
    "EDGE_SIGNING_SECRET": "mginv-edge-2024-...", // Harus sama dengan GAS Script Properties (EDGE_SIGNING_SECRET)
    "ALLOWED_ORIGINS": "https://yourdomain.com,http://localhost:8080",
    "CACHE_TTL": "300",
    "RATE_LIMIT_MAX": "60",
    "RATE_LIMIT_WINDOW": "60"
  }
}
```

### Install Dependencies & Test

```bash
cd workers
npm install
npm run dev    # Jalankan dev server di localhost:8787
```

### Test Endpoints

```bash
# Health check
curl http://localhost:8787/api/health -H "X-API-Key: mginv-public-2024-..."

# Get products
curl http://localhost:8787/api/products -H "X-API-Key: mginv-public-2024-..."

# Create test order
curl -X POST http://localhost:8787/api/orders \
  -H "X-API-Key: mginv-public-2024-..." \
  -H "Content-Type: application/json" \
  -d '{"namaPasien":"Test","whatsapp":"628123","items":[{"product":"Botox","price":500000,"qty":1,"subtotal":500000}],"total":500000}'

# Admin-only endpoint (orders list)
curl http://localhost:8787/api/orders -H "X-API-Key: mginv-admin-2024-..."
```

### Deploy ke Production

```bash
npm run deploy
# Output: https://mg-invoice-api.YOUR-SUBDOMAIN.workers.dev
```

---

## 4. Setup Frontend

### Update Konfigurasi

Buka `js/config.js` dan update:

```javascript
const APP_CONFIG = {
  API_BASE_URL: 'https://mg-invoice-api.YOUR-SUBDOMAIN.workers.dev',
  API_KEY: 'mginv-public-2024-...',  // Gunakan PUBLIC_API_KEY (scope public)
  // ...
};
```

### Test Lokal

Buka `index.html` di browser. Anda seharusnya melihat:
- ✅ Status badge **"Terhubung ke server"** (hijau)
- ✅ Kategori dan produk ter-load dari Google Sheets
- ✅ Harga default ter-isi otomatis saat pilih produk

### Deploy Frontend

Upload semua file ke hosting Anda:
```
index.html
js/config.js
js/api-client.js
```

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| Status "Offline" | Cek `API_BASE_URL` di config.js, pastikan Workers sudah deployed |
| 401 Unauthorized | Key tidak cocok. Cek `PUBLIC_API_KEY` (frontend) dan `GAS_API_KEY/EDGE_SIGNING_SECRET` (Workers ↔ GAS) |
| 502 Bad Gateway | GAS URL salah atau deployment expired. Re-deploy Apps Script |
| CORS Error | Tambahkan origin Anda di `ALLOWED_ORIGINS` di wrangler.jsonc |
| Empty products | Pastikan sheet "Produk" memiliki data dan header yang benar |
