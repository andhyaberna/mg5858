/**
 * ============================================================
 *  SheetHelpers.gs — Google Sheets CRUD Utility Functions
 *  MG Invoice (Form Pesanan Klinik)
 * ============================================================
 *
 *  Provides reusable helpers for reading/writing Google Sheets
 *  data. Used by Code.gs endpoint handlers.
 *
 *  IMPORTANT: Set SPREADSHEET_ID in Script Properties
 *  (File → Project settings → Script properties)
 *  Key: SPREADSHEET_ID
 *  Value: Your Google Sheets file ID
 * ============================================================
 */

// ─── Configuration ──────────────────────────────────────────

/**
 * Returns the active Spreadsheet bound to the script,
 * or opens by ID from Script Properties.
 */
function getSpreadsheet() {
  const props = PropertiesService.getScriptProperties();
  const ssId = props.getProperty('SPREADSHEET_ID');

  if (ssId) {
    return SpreadsheetApp.openById(ssId);
  }

  // Fallback: use bound spreadsheet (if script is container-bound)
  return SpreadsheetApp.getActiveSpreadsheet();
}

/**
 * Get a sheet by name. Throws descriptive error if not found.
 * @param {string} sheetName
 * @returns {GoogleAppsScript.Spreadsheet.Sheet}
 */
function getSheet(sheetName) {
  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    throw new Error(`Sheet "${sheetName}" tidak ditemukan. Pastikan nama sheet sudah benar.`);
  }

  return sheet;
}

// ─── READ Operations ────────────────────────────────────────

/**
 * Read all data from a sheet as an array of objects.
 * First row is treated as headers.
 *
 * @param {string} sheetName - Name of the sheet
 * @returns {Object[]} Array of row objects keyed by header names
 */
function getSheetData(sheetName) {
  const sheet = getSheet(sheetName);
  const data = sheet.getDataRange().getValues();

  if (data.length < 2) {
    return []; // Only headers or empty
  }

  const headers = data[0].map(h => String(h).trim());
  const rows = [];

  for (let i = 1; i < data.length; i++) {
    const row = {};
    let hasData = false;

    headers.forEach((header, colIndex) => {
      const cellValue = data[i][colIndex];
      row[header] = cellValue;

      if (cellValue !== '' && cellValue !== null && cellValue !== undefined) {
        hasData = true;
      }
    });

    if (hasData) {
      row._rowIndex = i + 1; // 1-indexed sheet row number
      rows.push(row);
    }
  }

  return rows;
}

/**
 * Find rows matching a specific column value.
 *
 * @param {string} sheetName - Name of the sheet
 * @param {string} columnName - Header name to search
 * @param {*} value - Value to match
 * @returns {Object[]} Matching rows
 */
function findRows(sheetName, columnName, value) {
  const allData = getSheetData(sheetName);
  return allData.filter(row => {
    const cellVal = String(row[columnName] || '').trim().toLowerCase();
    const searchVal = String(value).trim().toLowerCase();
    return cellVal === searchVal;
  });
}

/**
 * Get unique values from a specific column.
 *
 * @param {string} sheetName - Name of the sheet
 * @param {string} columnName - Header name
 * @returns {string[]} Unique values
 */
function getUniqueColumnValues(sheetName, columnName) {
  const allData = getSheetData(sheetName);
  const uniqueSet = new Set();

  allData.forEach(row => {
    const val = String(row[columnName] || '').trim();
    if (val) {
      uniqueSet.add(val);
    }
  });

  return Array.from(uniqueSet);
}

// ─── WRITE Operations ───────────────────────────────────────

/**
 * Append a new row to a sheet.
 *
 * @param {string} sheetName - Name of the sheet
 * @param {Object} data - Object with keys matching header names
 * @returns {number} The row number of the newly added row
 */
function appendRow(sheetName, data) {
  const sheet = getSheet(sheetName);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const rowData = [];

  headers.forEach(header => {
    const key = String(header).trim();
    rowData.push(data[key] !== undefined ? data[key] : '');
  });

  sheet.appendRow(rowData);

  // Flush to ensure write is committed
  SpreadsheetApp.flush();

  return sheet.getLastRow();
}

/**
 * Update an existing row by its 1-indexed row number.
 *
 * @param {string} sheetName - Name of the sheet
 * @param {number} rowIndex - 1-indexed row number in sheet
 * @param {Object} data - Object with keys matching header names (partial update OK)
 */
function updateRow(sheetName, rowIndex, data) {
  const sheet = getSheet(sheetName);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];

  headers.forEach((header, colIndex) => {
    const key = String(header).trim();
    if (data[key] !== undefined) {
      sheet.getRange(rowIndex, colIndex + 1).setValue(data[key]);
    }
  });

  SpreadsheetApp.flush();
}

/**
 * Delete a row by its 1-indexed row number.
 *
 * @param {string} sheetName - Name of the sheet
 * @param {number} rowIndex - 1-indexed row number
 */
function deleteRow(sheetName, rowIndex) {
  const sheet = getSheet(sheetName);

  if (rowIndex < 2 || rowIndex > sheet.getLastRow()) {
    throw new Error(`Row index ${rowIndex} diluar jangkauan.`);
  }

  sheet.deleteRow(rowIndex);
  SpreadsheetApp.flush();
}

// ─── Utility Functions ──────────────────────────────────────

/**
 * Generate a unique Order ID.
 * Format: MG-YYYYMMDD-XXXX (random 4-digit suffix)
 *
 * @returns {string} Unique order ID
 */
function generateOrderId() {
  const now = new Date();
  const dateStr = Utilities.formatDate(now, 'Asia/Jakarta', 'yyyyMMdd');
  const random = Math.floor(1000 + Math.random() * 9000); // 4-digit random
  return `MG-${dateStr}-${random}`;
}

/**
 * Get current timestamp in Jakarta timezone.
 *
 * @returns {string} Formatted timestamp
 */
function getJakartaTimestamp() {
  return Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');
}

/**
 * Validate that required fields are present in data object.
 *
 * @param {Object} data - Data to validate
 * @param {string[]} requiredFields - List of required field names
 * @returns {string|null} Error message or null if valid
 */
function validateRequired(data, requiredFields) {
  const missing = [];

  requiredFields.forEach(field => {
    if (data[field] === undefined || data[field] === null || String(data[field]).trim() === '') {
      missing.push(field);
    }
  });

  if (missing.length > 0) {
    return `Field wajib belum diisi: ${missing.join(', ')}`;
  }

  return null;
}
