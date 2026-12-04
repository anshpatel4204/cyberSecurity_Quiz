/**
 * A small in-memory simulator of the Google Apps Script services this project uses
 * (SpreadsheetApp, CacheService, PropertiesService, LockService, MailApp, ScriptApp triggers,
 * DriveApp (read-only folders and files), Utilities, ContentService). It lets the backend run locally for tests and for the dev server.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';

const ORDER = ['Config', 'Errors', 'Util', 'Security', 'Db', 'Validate', 'Mail', 'Auth', 'Quiz', 'Study', 'Users', 'Notify', 'Admin', 'Main', 'Setup'];

class Range {
  constructor(sheet, row, col, rows, cols) { Object.assign(this, { sheet, row, col, rows, cols }); }
  getValues() {
    const out = [];
    for (let r = 0; r < this.rows; r++) {
      const src = this.sheet.data[this.row - 1 + r] || [];
      const line = [];
      for (let c = 0; c < this.cols; c++) {
        const v = src[this.col - 1 + c];
        line.push(v === undefined ? '' : v);
      }
      out.push(line);
    }
    return out;
  }
  setValues(values) {
    if (values.length !== this.rows || values.some((l) => l.length !== this.cols)) throw new Error('Range size mismatch');
    values.forEach((line, r) => line.forEach((v, c) => this.sheet.write(this.row + r, this.col + c, v)));
    return this;
  }
  setValue(v) { this.sheet.write(this.row, this.col, v); return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
  setFontColor() { return this; }
}

class Sheet {
  constructor(name) { this.name = name; this.data = []; }
  getName() { return this.name; }
  write(row, col, v) {
    if (typeof v === 'string' && /^[=+\-@]/.test(v)) {
      throw new Error(`Formula-like value written unescaped to ${this.name}!R${row}C${col}: ${v}`);
    }
    if (typeof v === 'string' && v.startsWith("'")) v = v.slice(1); // Sheets stores it as plain text
    while (this.data.length < row) this.data.push([]);
    const line = this.data[row - 1];
    while (line.length < col) line.push('');
    line[col - 1] = v;
  }
  getLastRow() {
    for (let i = this.data.length - 1; i >= 0; i--) if (this.data[i].some((v) => v !== '' && v !== undefined)) return i + 1;
    return 0;
  }
  getLastColumn() { return Math.max(0, ...this.data.map((l) => l.length)); }
  getRange(row, col, rows = 1, cols = 1) { return new Range(this, row, col, rows, cols); }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  appendRow(values) { const r = this.getLastRow() + 1; values.forEach((v, i) => this.write(r, i + 1, v)); return this; }
  setFrozenRows() { return this; }
  hideColumns() { return this; }
}

class Spreadsheet {
  constructor() { this.sheets = [new Sheet('Sheet1')]; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  getSheets() { return this.sheets.slice(); }
  deleteSheet(s) { this.sheets = this.sheets.filter((x) => x !== s); }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/LOCAL-SIMULATOR/edit'; }
}

export function createRuntime({ srcDir, mailQuota = 100, log = false } = {}) {
  const clock = { offset: 0 };
  const RealDate = Date;
  class SimDate extends RealDate {
    constructor(...args) { if (args.length === 0) super(RealDate.now() + clock.offset); else super(...args); }
    static now() { return RealDate.now() + clock.offset; }
  }
  const ss = new Spreadsheet();
  const cache = new Map();
  const props = new Map();
  const mails = [];
  // Read-only Google Drive stand-in: folders with files. Tests and the dev server add folders through rt.drive.
  const driveFolders = [];
  let driveSeq = 0;
  const iterate = (list) => { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; };
  const fileApi = (f) => ({
    getId: () => f.id, getName: () => f.name, isTrashed: () => !!f.trashed, getSize: () => f.bytes.length,
    getBlob: () => ({ getBytes: () => Array.from(f.bytes, (b) => (b > 127 ? b - 256 : b)) })
  });
  const folderApi = (d) => ({
    getId: () => d.id, getName: () => d.name, isTrashed: () => !!d.trashed, getUrl: () => `https://drive.google.com/drive/folders/${d.id}`,
    getFilesByName: (n) => iterate(d.files.filter((f) => f.name === n).map(fileApi))
  });
  const driveApp = {
    getFolderById(id) {
      const d = driveFolders.find((x) => x.id === id);
      if (!d) throw new Error('No item with the given ID could be found, or you do not have permission to access it.');
      return folderApi(d);
    },
    getFoldersByName: (name) => iterate(driveFolders.filter((x) => x.name === name).map(folderApi))
  };
  const drive = {
    folders: driveFolders,
    /** addFolder('Name', { 'EH_MCQ_Book.pdf': Buffer }) → folder record (set .trashed = true to simulate deletion) */
    addFolder(name, files = {}) {
      const d = { id: `folder-${++driveSeq}`, name, trashed: false,
        files: Object.entries(files).map(([n, bytes]) => ({ id: `file-${++driveSeq}`, name: n, bytes: Uint8Array.from(bytes), trashed: false })) };
      driveFolders.push(d);
      return d;
    }
  };
  const triggers = [];
  let quota = mailQuota;
  let triggerSeq = 0;
  const lock = () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} });

  const services = {
    Date: SimDate,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    CacheService: {
      getScriptCache: () => ({
        get(k) { const e = cache.get(k); if (!e) return null; if (e.exp < SimDate.now()) { cache.delete(k); return null; } return e.v; },
        put(k, v, ttl = 600) {
          if (typeof v !== 'string') throw new Error('Cache values must be strings');
          if (v.length > 100 * 1024) throw new Error('Cache value too large');
          if (ttl > 21600) throw new Error('Cache TTL above 6 hours');
          cache.set(k, { v, exp: SimDate.now() + ttl * 1000 });
        },
        remove(k) { cache.delete(k); }
      })
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, String(v)) })
    },
    LockService: { getScriptLock: lock, getUserLock: lock },
    MailApp: {
      getRemainingDailyQuota: () => quota,
      sendEmail(msg) { if (quota < 1) throw new Error('Service invoked too many times for one day: email.'); quota--; mails.push(msg); }
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger(t) { const i = triggers.indexOf(t); if (i >= 0) triggers.splice(i, 1); },
      newTrigger(handler) {
        const spec = { handler, everyMinutes: null };
        const builder = {
          timeBased() { return builder; },
          everyMinutes(n) {
            if (![1, 5, 10, 15, 30].includes(n)) throw new Error('everyMinutes must be 1, 5, 10, 15 or 30');
            spec.everyMinutes = n; return builder;
          },
          create() {
            const id = `trigger-${++triggerSeq}`;
            const t = { getHandlerFunction: () => handler, getUniqueId: () => id, everyMinutes: spec.everyMinutes };
            triggers.push(t);
            return t;
          }
        };
        return builder;
      }
    },
    Utilities: { getUuid: () => randomUUID(), sleep: () => {}, base64Encode: (bytes) => Buffer.from(bytes.map((b) => b & 255)).toString('base64') },
    DriveApp: driveApp,
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return this.content; } })
    },
    console: log ? console : { log() {}, error: (...a) => console.error('[backend]', ...a), warn() {} }
  };

  const context = vm.createContext(services);
  const files = readdirSync(srcDir).filter((f) => f.endsWith('.gs')).map((f) => f.slice(0, -3));
  const names = [...ORDER.filter((n) => files.includes(n)), 'QuestionBank'];
  const code = names.map((n) => readFileSync(join(srcDir, `${n}.gs`), 'utf8')).join('\n;\n');
  vm.runInContext(code, context, { filename: 'backend.gs' });

  return {
    context, ss, mails, cache, clock, triggers, drive,
    /** Runs every installed time-driven trigger once, like Apps Script would on schedule. */
    runTriggers() { triggers.slice().forEach((t) => context[t.getHandlerFunction()]({ triggerUid: t.getUniqueId() })); },
    setQuota(n) { quota = n; },
    get quota() { return quota; },
    setup: () => context.setup(),
    post(payload) {
      const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
      return JSON.parse(context.doPost({ postData: { contents: body } }).getContent());
    },
    get: () => JSON.parse(context.doGet().getContent()),
    advance(ms) { clock.offset += ms; },
    lastCode(to) {
      const m = [...mails].reverse().find((x) => !to || x.to === to);
      const match = m && /(\d{6})/.exec(m.body);
      return match ? match[1] : null;
    },
    sheet(name) {
      const sh = ss.getSheetByName(name);
      const [head, ...rows] = sh.data;
      return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
    }
  };
}
