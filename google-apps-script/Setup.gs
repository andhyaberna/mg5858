/**
 * Setup.gs — Jalankan fungsi ini SEKALI untuk inisialisasi Google Sheets.
 *
 * Cara pakai:
 *  1. Buka Apps Script editor
 *  2. Pilih fungsi "setupSpreadsheet" dari dropdown
 *  3. Klik Run (▶)
 *  4. Izinkan permissions yang diminta
 */

// ─── Data Produk ─────────────────────────────────────────────────────────────

const PRODUK_DATA = [
  // [Kategori, Nama Produk, Harga Default]
  // Perawatan Injeksi & Filler
  ["Perawatan Injeksi & Filler (Suntikan)", "Botox", 500000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Collagen Stimulator", 750000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Eye Booster", 600000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Filler Bibir Premium", 1500000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Filler Cuping", 800000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Filler Dagu Premium", 2000000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Filler Hidung 1/2 cc", 1200000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Hormon Anti Acne", 350000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Injeksi Acne", 250000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Injeksi Brightening", 400000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Injeksi Collagen", 500000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Injeksi Hormon", 350000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Injeksi Keloid", 300000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Injeksi Melasma", 400000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Meso Paris", 750000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Mikro Botox", 600000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Remove Filler", 500000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Skin Booster", 800000],
  ["Perawatan Injeksi & Filler (Suntikan)", "Skin Booster Plasma", 900000],
  // Tanam Benang
  ["Tanam Benang (Thread Lift)", "Benang Collagen", 1500000],
  ["Tanam Benang (Thread Lift)", "Tanam Benang Batang Hidung", 2500000],
  ["Tanam Benang (Thread Lift)", "Tanam Benang Cuping Hidung", 1800000],
  ["Tanam Benang (Thread Lift)", "Tarik benang pipi", 2000000],
  // Laser & IPL
  ["Laser & IPL", "IPL Hair Removal", 300000],
  ["Laser & IPL", "IPL Rejuve & Brightening", 400000],
  ["Laser & IPL", "Laser Pigment Removal", 500000],
  // Infus & Terapi Tubuh
  ["Infus & Terapi Tubuh", "Infus Brightening", 450000],
  ["Infus & Terapi Tubuh", "Infuse Whitening", 500000],
  ["Infus & Terapi Tubuh", "Mesolipo Lengan", 800000],
  ["Infus & Terapi Tubuh", "Messolipo", 900000],
  ["Infus & Terapi Tubuh", "Slimming Body", 600000],
  // Perawatan Wajah & Kulit
  ["Perawatan Wajah & Kulit (Facial)", "Facial Miracle Glow", 350000],
  ["Perawatan Wajah & Kulit (Facial)", "Peeling", 400000],
  // Produk Skin Care & Obat
  ["Produk Skin Care & Obat (Topikal/Oral)", "FlawLessCaps (Suplemen)", 250000],
  ["Produk Skin Care & Obat (Topikal/Oral)", "Obat Jerawat", 150000],
  ["Produk Skin Care & Obat (Topikal/Oral)", "Skin Care Paket Lengkap Premium", 1200000],
  ["Produk Skin Care & Obat (Topikal/Oral)", "Skincare Fleur Beauty", 350000],
  ["Produk Skin Care & Obat (Topikal/Oral)", "Skincare Miracle Glow", 400000],
  // Layanan Medis & Cek Kesehatan
  ["Layanan Medis & Cek Kesehatan", "Bedah Minor Dan Rawat Luka", 300000],
  ["Layanan Medis & Cek Kesehatan", "Cek Asam Urat", 50000],
  ["Layanan Medis & Cek Kesehatan", "Cek Kolestrol", 50000],
  // Paket & Penjualan
  ["Paket & Penjualan", "Paket Bundling", 0],
  ["Paket & Penjualan", "Paket Reseller Fleur Beauty", 0],
  // Administrasi, Alat & Lain-Lain
  ["Administrasi, Alat & Lain-Lain", "Biaya Tambahan", 0],
  ["Administrasi, Alat & Lain-Lain", "Jasa Infus", 100000],
  ["Administrasi, Alat & Lain-Lain", "Penjepit hidung", 150000],
  ["Administrasi, Alat & Lain-Lain", "Subsisi", 500000],
  ["Administrasi, Alat & Lain-Lain", "Subsisi Grow Faktor & Stem Cell", 1500000],
  ["Administrasi, Alat & Lain-Lain", "Subsisi Plasma Booster", 800000],
];

// ─── Setup Utama ─────────────────────────────────────────────────────────────

/**
 * Inisialisasi spreadsheet: buat sheet Produk & Orders, isi data produk.
 * Jalankan SEKALI saat pertama kali setup.
 */
function setupSpreadsheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  setupSheetProduk(ss);
  setupSheetOrders(ss);

  // Simpan Spreadsheet ID ke Script Properties agar Code.gs bisa pakai
  const props = PropertiesService.getScriptProperties();
  props.setProperty('SPREADSHEET_ID', ss.getId());

  SpreadsheetApp.getUi().alert(
    'Setup Selesai!\n\n' +
    'Spreadsheet ID: ' + ss.getId() + '\n\n' +
    'Salin ID ini ke:\n' +
    '• Script Properties (sudah otomatis tersimpan)\n' +
    '• workers/wrangler.jsonc jika menggunakan Cloudflare Workers'
  );

  Logger.log('Setup selesai. Spreadsheet ID: ' + ss.getId());
}

// ─── Sheet: Produk ────────────────────────────────────────────────────────────

function setupSheetProduk(ss) {
  let sheet = ss.getSheetByName('Produk');

  if (sheet) {
    // Tanya konfirmasi jika sheet sudah ada
    const ui = SpreadsheetApp.getUi();
    const resp = ui.alert(
      'Sheet "Produk" sudah ada.',
      'Hapus dan buat ulang? (data lama akan hilang)',
      ui.ButtonSet.YES_NO
    );
    if (resp !== ui.Button.YES) return;
    ss.deleteSheet(sheet);
  }

  sheet = ss.insertSheet('Produk');

  // Header
  const headers = [['Kategori', 'Nama Produk', 'Harga Default']];
  sheet.getRange(1, 1, 1, 3).setValues(headers);

  // Style header
  const headerRange = sheet.getRange(1, 1, 1, 3);
  headerRange.setBackground('#4a86e8');
  headerRange.setFontColor('#ffffff');
  headerRange.setFontWeight('bold');
  headerRange.setFontSize(11);

  // Isi data produk
  if (PRODUK_DATA.length > 0) {
    sheet.getRange(2, 1, PRODUK_DATA.length, 3).setValues(PRODUK_DATA);

    // Format kolom Harga Default sebagai Rupiah
    sheet.getRange(2, 3, PRODUK_DATA.length, 1)
      .setNumberFormat('"Rp"#,##0');
  }

  // Lebar kolom
  sheet.setColumnWidth(1, 300); // Kategori
  sheet.setColumnWidth(2, 280); // Nama Produk
  sheet.setColumnWidth(3, 140); // Harga Default

  // Freeze header row
  sheet.setFrozenRows(1);

  // Auto filter
  sheet.getRange(1, 1, 1, 3).createFilter();

  Logger.log('Sheet "Produk" dibuat dengan ' + PRODUK_DATA.length + ' produk.');
}

// ─── Sheet: Orders ────────────────────────────────────────────────────────────

function setupSheetOrders(ss) {
  let sheet = ss.getSheetByName('Orders');

  if (sheet) {
    const ui = SpreadsheetApp.getUi();
    const resp = ui.alert(
      'Sheet "Orders" sudah ada.',
      'Hapus dan buat ulang? (data lama akan hilang)',
      ui.ButtonSet.YES_NO
    );
    if (resp !== ui.Button.YES) return;
    ss.deleteSheet(sheet);
  }

  sheet = ss.insertSheet('Orders');

  // Header
  const headers = [['Order ID', 'Timestamp', 'Nama Pasien', 'WhatsApp', 'Items JSON', 'Total', 'Status']];
  sheet.getRange(1, 1, 1, 7).setValues(headers);

  // Style header
  const headerRange = sheet.getRange(1, 1, 1, 7);
  headerRange.setBackground('#0f9d58');
  headerRange.setFontColor('#ffffff');
  headerRange.setFontWeight('bold');
  headerRange.setFontSize(11);

  // Lebar kolom
  sheet.setColumnWidth(1, 180); // Order ID
  sheet.setColumnWidth(2, 160); // Timestamp
  sheet.setColumnWidth(3, 180); // Nama Pasien
  sheet.setColumnWidth(4, 140); // WhatsApp
  sheet.setColumnWidth(5, 400); // Items JSON
  sheet.setColumnWidth(6, 130); // Total
  sheet.setColumnWidth(7, 100); // Status

  // Freeze header row
  sheet.setFrozenRows(1);

  // Auto filter
  sheet.getRange(1, 1, 1, 7).createFilter();

  Logger.log('Sheet "Orders" dibuat.');
}

// ─── Utilitas Tambahan ────────────────────────────────────────────────────────

/**
 * Tampilkan Spreadsheet ID di log — berguna saat troubleshooting.
 */
function printSpreadsheetId() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Logger.log('Spreadsheet ID: ' + ss.getId());
  SpreadsheetApp.getUi().alert('Spreadsheet ID:\n' + ss.getId());
}

/**
 * Reset sheet Orders (hapus semua data, pertahankan header).
 * Gunakan hati-hati — data orders akan terhapus permanen.
 */
function resetOrders() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName('Orders');
  if (!sheet) {
    SpreadsheetApp.getUi().alert('Sheet "Orders" tidak ditemukan.');
    return;
  }

  const ui = SpreadsheetApp.getUi();
  const resp = ui.alert(
    'PERINGATAN',
    'Semua data orders akan dihapus permanen. Lanjutkan?',
    ui.ButtonSet.YES_NO
  );
  if (resp !== ui.Button.YES) return;

  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.deleteRows(2, lastRow - 1);
  }
  Logger.log('Sheet "Orders" direset.');
}
