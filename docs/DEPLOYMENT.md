# Deployment Guide — MG Invoice

Panduan deploy ke production untuk semua komponen.

---

## Pre-Deployment Checklist

- [ ] Google Sheets sudah berisi data produk
- [ ] Google Apps Script sudah di-test via `testEndpoints()`
- [ ] API key sudah di-set di Script Properties DAN wrangler.jsonc
- [ ] Cloudflare Workers sudah di-test lokal via `wrangler dev`
- [ ] `js/config.js` sudah pakai URL Workers production (bukan localhost)
- [ ] ALLOWED_ORIGINS sudah di-set ke domain production

---

## 1. Deploy Google Apps Script

```
Di Apps Script Editor:
Deploy → Manage deployments → Edit (✏️) → Version: New version → Deploy
```

> [!WARNING]
> Setiap kali mengubah kode GAS, Anda harus membuat **new version** untuk perubahan aktif. Edit deployment → pilih "New version" → Deploy.

**URL tidak berubah** selama Anda edit deployment yang existing (bukan buat deployment baru).

---

## 2. Deploy Cloudflare Workers

### Via CLI

```bash
cd workers
npm run deploy
```

Output: `https://mg-invoice-api.YOUR-SUBDOMAIN.workers.dev`

### Custom Domain (Opsional)

1. Cloudflare Dashboard → Workers & Pages → `mg-invoice-api`
2. **Settings → Triggers → Custom Domains**
3. Tambahkan: `api.yourdomain.com`
4. DNS otomatis dikonfigurasi oleh Cloudflare

### Environment Variables (Production)

Untuk keamanan, gunakan **secrets** (bukan vars di wrangler.jsonc) untuk production:

```bash
wrangler secret put GAS_URL
# Masukkan Google Apps Script URL

wrangler secret put GAS_API_KEY
# Masukkan key khusus inter-service (Worker -> GAS)

wrangler secret put PUBLIC_API_KEY
# Key untuk endpoint scope public (kiosk/front-office)

wrangler secret put ADMIN_API_KEY
# Key untuk endpoint admin (orders, mutasi produk)

wrangler secret put EDGE_SIGNING_SECRET
# Secret HMAC untuk signature Worker -> GAS (disarankan)
```

---

## 3. Deploy Frontend

Upload file berikut ke hosting:

```
index.html
js/config.js
js/api-client.js
```

Hosting options:
- **Cloudflare Pages** (gratis, recommended)
- **Netlify** / **Vercel**
- **Hosting existing** Anda

### Deploy ke Cloudflare Pages

```bash
# Dari root project (d:\MG INVOICE)
npx wrangler pages deploy . --project-name=mg-invoice
```

---

## Security Best Practices

| Practice | Implementation |
|----------|---------------|
| Key separation | Pisahkan `PUBLIC_API_KEY`, `ADMIN_API_KEY`, dan `GAS_API_KEY` |
| API Key rotation | Rotasi key setiap 3-6 bulan |
| HTTPS only | Workers otomatis HTTPS. Pastikan frontend juga HTTPS |
| CORS strict | Set `ALLOWED_ORIGINS` ke domain production saja |
| Rate limiting | Default 60 req/min. Turunkan jika perlu |
| Monitoring | Cloudflare Dashboard → Analytics untuk monitoring |

---

## Monitoring

### Cloudflare Workers Analytics
- Dashboard → Workers → `mg-invoice-api` → **Analytics**
- Lihat: request count, latency, errors, CPU time

### Google Apps Script Logs
- Apps Script Editor → **Executions** (di sidebar kiri)
- Filter by status: Failed, untuk investigasi errors

### Error Alerts
Gunakan Cloudflare Notifications:
- Dashboard → Notifications → Create → **Workers: Error Rate Alert**

---

## Updating

### Update Produk
Langsung edit di Google Sheets → Sheet "Produk". Cache akan expire dalam 5 menit.

Untuk instant update, hit endpoint:
```bash
curl -X POST https://your-worker/api/products \
  -H "X-API-Key: your-admin-key" \
  -H "Content-Type: application/json" \
  -d '{"kategori":"...","nama":"...","harga":0}'
```

### Update Kode
1. Edit file yang perlu diubah
2. Re-deploy:
   - GAS: Deploy → Manage deployments → Edit → New version
   - Workers: `npm run deploy`
   - Frontend: Upload ulang / re-deploy Pages

---

## Architecture Diagram

```
┌──────────────┐     ┌─────────────────────┐     ┌──────────────────┐     ┌───────────────┐
│   Frontend   │────▶│  Cloudflare Workers  │────▶│ Google Apps      │────▶│ Google Sheets │
│  index.html  │◀────│  (Edge Middleware)   │◀────│ Script (API)     │◀────│ (Database)    │
│  config.js   │     │                     │     │                  │     │               │
│  api-client  │     │  • CORS             │     │  • CRUD ops      │     │  • Produk     │
│              │     │  • Auth (API Key)   │     │  • Validation    │     │  • Orders     │
│              │     │  • Rate Limiting    │     │  • JSON response │     │               │
│              │     │  • Caching (5min)   │     │                  │     │               │
│              │     │  • Security Headers │     │                  │     │               │
└──────────────┘     └─────────────────────┘     └──────────────────┘     └───────────────┘
```
