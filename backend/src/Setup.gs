/**
 * Setup.gs: run setup() once from the Apps Script editor after pasting the code.
 * It creates the sheets, formats them and asks for the permissions the app needs.
 * Running it again is safe: existing data is never touched. New columns that a newer version
 * adds at the end of a sheet are filled in automatically, and header rows of empty sheets are
 * refreshed, so an older layout is upgraded before anyone uses it.
 */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Open this script from the Google Sheet (Extensions → Apps Script) so it is attached to the sheet.');
  Object.keys(CONFIG.SHEETS).forEach(function (k) {
    var def = CONFIG.SHEETS[k];
    var sh = ss.getSheetByName(def.name) || ss.insertSheet(def.name);
    var width = Math.max(sh.getLastColumn(), def.columns.length);
    var current = sh.getLastRow() ? sh.getRange(1, 1, 1, width).getValues()[0] : [];
    var same = def.columns.every(function (c, i) { return current[i] === c; }) && current.slice(def.columns.length).every(function (v) { return v === ''; });
    if (same) return;
    // A newer version that only adds columns at the end: write the missing headers, keep every row.
    var n = 0;
    while (n < def.columns.length && current[n] === def.columns[n]) n++;
    if (n > 0 && current.slice(n).every(function (v) { return v === ''; })) {
      sh.getRange(1, n + 1, 1, def.columns.length - n).setValues([def.columns.slice(n)])
        .setFontWeight('bold').setBackground('#e8edff').setFontColor('#1a2a6c');
      console.log('Added column(s) ' + def.columns.slice(n).join(', ') + ' to the "' + def.name + '" sheet.');
      return;
    }
    if (sh.getLastRow() > 1) {
      throw new Error('The "' + def.name + '" sheet already has data in an older column layout. Use a new spreadsheet for this version.');
    }
    var blank = []; for (var i = 0; i < width; i++) blank.push('');
    if (sh.getLastRow()) sh.getRange(1, 1, 1, width).setValues([blank]);
    sh.getRange(1, 1, 1, def.columns.length).setValues([def.columns])
      .setFontWeight('bold').setBackground('#e8edff').setFontColor('#1a2a6c');
    sh.setFrozenRows(1);
  });
  var users = ss.getSheetByName(CONFIG.SHEETS.USERS.name);
  users.hideColumns(7, 2); // PasswordHash, PasswordSalt: not useful to read
  var first = ss.getSheets()[0];
  if (first.getName() === 'Sheet1' && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);

  Security.secret();                    // creates the token-signing secret
  MailApp.getRemainingDailyQuota();     // triggers the email permission prompt
  ScriptApp.getProjectTriggers();       // triggers the permission prompt for background announcement sending
  Study.check().forEach(function (line) { console.log(line); }); // asks to read Google Drive (study PDFs) and reports them
  console.log('Setup complete. Subjects: ' + Catalog.subjects().map(function (s) { return s.code + ' (' + s.status + ')'; }).join(', ') +
    '. Admin emails: ' + CONFIG.ADMIN_EMAILS.join(', '));
}

/** Optional helper: make an existing account an admin. Edit the email and run once. */
function makeAdmin() {
  var email = 'someone@gmail.com';
  var em = Validate.email(email);
  var u = Db.find(CONFIG.SHEETS.USERS, function (x) { return x.EmailKey === em.key; });
  if (!u) throw new Error('No account found for ' + email);
  Db.update(CONFIG.SHEETS.USERS, u._row, { Role: 'admin' });
  console.log(email + ' is now an admin.');
}
