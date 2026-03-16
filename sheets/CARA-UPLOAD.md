# Cara Setup Google Sheets untuk MG Invoice

Ada **dua cara** — pilih salah satu yang lebih mudah.

---

## Cara 1: Import CSV (Paling Cepat)

### Langkah-langkah:

1. **Buat Google Sheets baru**
   - Buka [sheets.google.com](https://sheets.google.com)
   - Klik **"+ Blank"** untuk spreadsheet baru
   - Beri nama: `MG Invoice`

2. **Import sheet Produk**
   - Klik nama sheet di bawah (default: `Sheet1`) → rename menjadi **`Produk`**
   - Klik menu **File → Import**
   - Pilih tab **Upload** → drag file `Produk.csv`
   - Pengaturan import:
     - Import location: **Replace current sheet**
     - Separator type: **Comma**
     - Convert text to numbers: **Yes**
   - Klik **Import data**

3. **Tambah sheet Orders**
   - Klik **"+"** di bawah untuk tambah sheet baru
   - Rename menjadi **`Orders`**
   - Klik menu **File → Import**
   - Pilih **Upload** → drag file `Orders.csv`
   - Pengaturan: **Replace current sheet**, separator: **Comma**
   - Klik **Import data**

4. **Catat Spreadsheet ID**
   - Lihat URL browser: `https://docs.google.com/spreadsheets/d/`**`SPREADSHEET_ID`**`/edit`
   - Salin **SPREADSHEET_ID** tersebut

---

## Cara 2: Apps Script Setup Otomatis (Lebih Rapi)

### Langkah-langkah:

1. **Buat Google Sheets baru** (sama seperti Cara 1 langkah 1)

2. **Buka Apps Script**
   - Klik menu **Extensions → Apps Script**

3. **Copy file Setup.gs**
   - Di editor Apps Script, klik **"+"** → pilih **Script**
   - Beri nama file: `Setup`
   - Hapus isi default, paste seluruh isi file `google-apps-script/Setup.gs`

4. **Jalankan setup**
   - Pilih fungsi **`setupSpreadsheet`** dari dropdown
   - Klik **▶ Run**
   - Izinkan permissions yang diminta (klik **Review permissions → Allow**)
   - Tunggu selesai — akan muncul popup dengan Spreadsheet ID

5. **Salin Spreadsheet ID** dari popup yang muncul

---

## Langkah Selanjutnya (Wajib)

Setelah sheet siap, lanjutkan setup Apps Script backend:

1. **Copy semua file `.gs`** ke Apps Script editor:
   - `Code.gs`
   - `SheetHelpers.gs`
   - `Setup.gs` (sudah ada dari langkah di atas)

2. **Set Script Properties**
   - Di Apps Script: **Project Settings → Script Properties**
   - Tambahkan:
     ```
     SPREADSHEET_ID = [ID dari langkah di atas]
     API_KEY        = [buat secret key acak, min 32 karakter]
     ```

3. **Deploy sebagai Web App**
   - Klik **Deploy → New deployment**
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Klik **Deploy** → salin **Web App URL**

4. **Update konfigurasi**
   - `workers/wrangler.jsonc` → isi `GAS_URL` dan `API_KEY`
   - `js/config.js` → isi `API_BASE_URL` dan `API_KEY`

---

## Struktur Sheet yang Benar

### Sheet: `Produk`
| Kolom | Tipe | Contoh |
|-------|------|--------|
| Kategori | Text | `Perawatan Injeksi & Filler (Suntikan)` |
| Nama Produk | Text | `Botox` |
| Harga Default | Number | `500000` |

### Sheet: `Orders`
| Kolom | Tipe | Keterangan |
|-------|------|------------|
| Order ID | Text | Auto-generate: `MG-20260316-4827` |
| Timestamp | DateTime | Auto: `2026-03-16 14:30:00` |
| Nama Pasien | Text | Nama pasien |
| WhatsApp | Text | Format: `628123456789` |
| Items JSON | Text | JSON array produk yang dipesan |
| Total | Number | Total harga dalam Rupiah |
| Status | Text | `completed` / `pending` |
