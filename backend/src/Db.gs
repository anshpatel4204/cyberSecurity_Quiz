/**
 * Db.gs: tiny table layer over Google Sheets. Rows are read and written as plain objects
 * keyed by the column names in CONFIG.SHEETS.
 */
var Db = (function () {
  function spreadsheet() { return SpreadsheetApp.getActiveSpreadsheet(); }

  function sheet(def) {
    var sh = spreadsheet().getSheetByName(def.name);
    if (!sh) throw Errors.server('Missing sheet "' + def.name + '". Run setup() once in the Apps Script editor.');
    return sh;
  }

  // Values typed by users are stored as text. A leading = + - @ would make Sheets/Excel treat
  // the cell as a formula, so such values are prefixed with an apostrophe.
  function safeCell(v) {
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) return "'" + v;
    return v === undefined || v === null ? '' : v;
  }

  function toRow(def, obj) {
    return def.columns.map(function (c) { return safeCell(obj[c]); });
  }

  function toObj(def, row, rowNumber) {
    var o = { _row: rowNumber };
    def.columns.forEach(function (c, i) { o[c] = row[i]; });
    return o;
  }

  function all(def) {
    var sh = sheet(def);
    var last = sh.getLastRow();
    if (last < 2) return [];
    var values = sh.getRange(2, 1, last - 1, def.columns.length).getValues();
    var out = [];
    for (var i = 0; i < values.length; i++) {
      if (values[i][0] === '' || values[i][0] === null) continue;
      out.push(toObj(def, values[i], i + 2));
    }
    return out;
  }

  /** One row by row number, or null when it is empty. */
  function get(def, rowNumber) {
    var row = sheet(def).getRange(rowNumber, 1, 1, def.columns.length).getValues()[0];
    return row[0] === '' || row[0] === null ? null : toObj(def, row, rowNumber);
  }

  function find(def, predicate) {
    var rows = all(def);
    for (var i = 0; i < rows.length; i++) if (predicate(rows[i])) return rows[i];
    return null;
  }

  function insert(def, obj) {
    sheet(def).appendRow(toRow(def, obj));
  }

  function insertMany(def, objs) {
    if (!objs.length) return;
    var sh = sheet(def);
    var start = sh.getLastRow() + 1;
    sh.getRange(start, 1, objs.length, def.columns.length).setValues(objs.map(function (o) { return toRow(def, o); }));
  }

  // Updates only the given fields of an existing row.
  function update(def, rowNumber, fields) {
    var sh = sheet(def);
    var range = sh.getRange(rowNumber, 1, 1, def.columns.length);
    var row = range.getValues()[0];
    def.columns.forEach(function (c, i) {
      if (Object.prototype.hasOwnProperty.call(fields, c)) row[i] = safeCell(fields[c]);
    });
    range.setValues([row]);
  }

  /** Throws a clear message when a sheet's header row is older than CONFIG (setup() not re-run). */
  function requireColumns(def) {
    var sh = sheet(def);
    var head = sh.getRange(1, 1, 1, def.columns.length).getValues()[0];
    var ok = def.columns.every(function (c, i) { return head[i] === c; });
    if (!ok) throw Errors.server('The "' + def.name + '" sheet needs an update. Run setup() once in the Apps Script editor.');
  }

  function withLock(fn) {
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) throw Errors.busy();
    try { return fn(); } finally { lock.releaseLock(); }
  }

  function audit(email, event, detail) {
    try {
      insert(CONFIG.SHEETS.AUDIT, { Timestamp: new Date(), Email: email || '', Event: event, Detail: detail || '' });
    } catch (e) { console.error('audit failed: ' + e); }
  }

  return { spreadsheet: spreadsheet, sheet: sheet, all: all, get: get, find: find, insert: insert, insertMany: insertMany,
    update: update, withLock: withLock, audit: audit, safeCell: safeCell, requireColumns: requireColumns };
})();
