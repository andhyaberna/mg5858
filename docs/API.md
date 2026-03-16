# API Documentation — MG Invoice

Base URL: `https://mg-invoice-api.YOUR-SUBDOMAIN.workers.dev`

## Authentication

Semua request harus menyertakan API key via salah satu cara:

| Method | Example |
|--------|---------|
| Header (recommended) | `X-API-Key: your-key` |
| Bearer Token | `Authorization: Bearer your-key` |
| Query Parameter | `?api_key=your-key` |

### Authorization (Scopes)

API memiliki 2 scope:

| Scope | Kegunaan | Key yang dipakai |
|------|----------|------------------|
| `public` | Front-office: produk, kategori, create order, health | `PUBLIC_API_KEY` |
| `admin` | Back-office: list orders, order detail, mutasi produk | `ADMIN_API_KEY` |

Catatan:
- Endpoint `admin` akan mengembalikan **403** jika memakai key `public`.

---

## Endpoints

### Products

#### `GET /api/products`

Ambil semua produk. Optional filter by category.

**Scope:** `public`

**Query Parameters:**
| Param | Type | Description |
|-------|------|-------------|
| `category` | string | Filter by kategori (optional) |

**Response:**
```json
{
  "success": true,
  "message": "42 produk ditemukan",
  "data": [
    {
      "kategori": "Perawatan Injeksi & Filler (Suntikan)",
      "nama": "Botox",
      "harga": 500000
    }
  ],
  "timestamp": "2024-01-15 14:30:00"
}
```

#### `POST /api/products`

Tambah produk baru.

**Scope:** `admin`

**Body:**
```json
{
  "kategori": "Laser & IPL",
  "nama": "CO2 Fractional Laser",
  "harga": 1500000
}
```

#### `PUT /api/products`

Update produk existing.

**Scope:** `admin`

**Body:**
```json
{
  "rowIndex": 5,
  "nama": "Updated Product Name",
  "harga": 750000
}
```

#### `DELETE /api/products`

Hapus produk.

**Scope:** `admin`

**Body:**
```json
{
  "rowIndex": 5
}
```

---

### Categories

#### `GET /api/categories`

Ambil daftar kategori unik.

**Response:**
```json
{
  "success": true,
  "data": [
    "Perawatan Injeksi & Filler (Suntikan)",
    "Tanam Benang (Thread Lift)",
    "Laser & IPL"
  ]
}
```

---

### Orders

#### `GET /api/orders`

Ambil riwayat pesanan (newest first).

**Scope:** `admin`

**Query Parameters:**
| Param | Type | Default | Description |
|-------|------|---------|-------------|
| `status` | string | - | Filter by status |
| `limit` | number | 50 | Max results |

**Response:**
```json
{
  "success": true,
  "data": [
    {
      "orderId": "MG-20240115-4827",
      "timestamp": "2024-01-15 14:30:00",
      "namaPasien": "Siti Aminah",
      "whatsapp": "628123456789",
      "items": [
        { "product": "Botox", "price": 500000, "qty": 1, "subtotal": 500000 }
      ],
      "total": 500000,
      "status": "completed"
    }
  ]
}
```

#### `GET /api/orders/:orderId`

Ambil detail satu pesanan.

**Scope:** `admin`

#### `POST /api/orders`

Buat pesanan baru.

**Scope:** `public`

**Body:**
```json
{
  "namaPasien": "Siti Aminah",
  "whatsapp": "628123456789",
  "items": [
    {
      "product": "Botox",
      "category": "Perawatan Injeksi & Filler (Suntikan)",
      "price": 500000,
      "qty": 2,
      "subtotal": 1000000
    }
  ],
  "total": 1000000
}
```

**Response:**
```json
{
  "success": true,
  "message": "Pesanan berhasil disimpan",
  "data": {
    "orderId": "MG-20240115-4827",
    "rowNumber": 15,
    "timestamp": "2024-01-15 14:30:00"
  }
}
```

---

### Health

#### `GET /api/health`

Cek status API.

**Scope:** `public`

**Response:**
```json
{
  "success": true,
  "data": { "status": "healthy", "version": "1.0.0" }
}
```

---

## Error Responses

```json
{
  "success": false,
  "error": {
    "message": "Deskripsi error",
    "code": 400
  }
}
```

| Code | Meaning |
|------|---------|
| 400 | Bad Request — Parameter/body tidak valid |
| 401 | Unauthorized — API key salah/tidak ada |
| 404 | Not Found — Endpoint atau resource tidak ditemukan |
| 429 | Too Many Requests — Rate limited |
| 500 | Internal Error — Server error |
| 502 | Bad Gateway — Google Apps Script tidak bisa dijangkau |

---

## Rate Limiting

- **60 requests/menit** per IP (configurable)
- Response headers:
  - `X-RateLimit-Limit`: Total request allowed per window
  - `X-RateLimit-Remaining`: Requests remaining
  - `X-RateLimit-Reset`: Seconds until rate limit resets

---

## Caching

- GET responses di-cache di Cloudflare edge selama **5 menit** (configurable)
- Response headers:
  - `X-Cache: HIT` — Served from cache
  - `X-Cache: MISS` — Fetched from origin
- Cache otomatis di-invalidate setelah POST/PUT/DELETE
