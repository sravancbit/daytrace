/* =========================================================================
   apps-script-fakes.js — a small in-memory stand-in for Google Drive,
   Sheets and the other Apps Script services, so the REAL backup script
   (apps-script/Code.gs) can run inside the tests.

   createFakeScript() loads Code.gs, fills in a folder ID and password,
   and returns:
     call(payload)    what the app's request gets back (like doPost)
     transport        async function to use as window.DAYTRACE_FAKE_BACKUP
     env              the fake Drive: paths(), file(path), rows(tabName)
     offline = true   makes transport fail like a lost connection
     requests         every payload received (passwords included)

   Like the real services, setValues() throws if the data does not match
   the range size, and getRange() needs at least 1 row and 1 column.
   ========================================================================= */

let nextId = 1;
const newId = (p) => `${p}${nextId++}`;

function iterator(list) {
  let i = 0;
  return { hasNext: () => i < list.length, next: () => list[i++] };
}

function makeEnv(rootId) {
  const items = new Map(); // id → folder or file

  class FakeFile {
    constructor({ name, mime, bytes = null, content = '', parent = null, spreadsheet = null }) {
      this.id = newId('file'); this.name = name; this.mime = mime; this.bytes = bytes; this.content = content;
      this.parent = parent; this.description = ''; this.spreadsheet = spreadsheet;
      items.set(this.id, this);
    }
    getId() { return this.id; }
    getName() { return this.name; }
    getUrl() { return `https://drive.example/file/${this.id}`; }
    getMimeType() { return this.mime; }
    setDescription(d) { this.description = d; return this; }
    getDescription() { return this.description; }
    setContent(c) { this.content = c; return this; }
    moveTo(folder) { this.parent = folder.id; return this; }
  }

  class FakeFolder {
    constructor(name, parent = null, id = null) {
      this.id = id || newId('folder'); this.name = name; this.parent = parent;
      items.set(this.id, this);
    }
    getId() { return this.id; }
    getName() { return this.name; }
    children() { return [...items.values()].filter((x) => x.parent === this.id); }
    getFoldersByName(n) { return iterator(this.children().filter((x) => x instanceof FakeFolder && x.name === n)); }
    getFilesByName(n) { return iterator(this.children().filter((x) => x instanceof FakeFile && x.name === n)); }
    createFolder(n) { return new FakeFolder(n, this.id); }
    createFile(blobOrName, content, mime) {
      if (typeof blobOrName === 'string') return new FakeFile({ name: blobOrName, content, mime, parent: this.id });
      return new FakeFile({ name: blobOrName.name, mime: blobOrName.mime, bytes: blobOrName.bytes, parent: this.id });
    }
  }

  class FakeRange {
    constructor(sheet, r, c, nr, nc) {
      if (!(nr >= 1 && nc >= 1)) throw new Error(`The number of rows/columns in the range must be at least 1 (got ${nr}×${nc})`);
      Object.assign(this, { sheet, r, c, nr, nc });
    }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) row.push(this.sheet.cell(this.r + i, this.c + j));
        out.push(row);
      }
      return out;
    }
    setValues(v) {
      if (v.length !== this.nr || v.some((row) => row.length !== this.nc)) {
        throw new Error(`The data has ${v.length}×${v[0] && v[0].length} values but the range is ${this.nr}×${this.nc}`);
      }
      v.forEach((row, i) => row.forEach((x, j) => this.sheet.set(this.r + i, this.c + j, x)));
      return this;
    }
    setNumberFormat() { return this; }
  }

  class FakeSheet {
    constructor(name) { this.name = name; this.data = []; }
    getName() { return this.name; }
    cell(r, c) { return (this.data[r - 1] && this.data[r - 1][c - 1] !== undefined) ? this.data[r - 1][c - 1] : ''; }
    set(r, c, x) { while (this.data.length < r) this.data.push([]); this.data[r - 1][c - 1] = x; }
    getLastRow() {
      for (let r = this.data.length; r > 0; r--) if ((this.data[r - 1] || []).some((x) => x !== '' && x !== undefined)) return r;
      return 0;
    }
    getLastColumn() { return this.data.reduce((m, row) => Math.max(m, row.length), 0); }
    getRange(r, c, nr = 1, nc = 1) { return new FakeRange(this, r, c, nr, nc); }
    setFrozenRows() { return this; }
  }

  class FakeSpreadsheet {
    constructor(name) {
      this.sheets = [new FakeSheet('Sheet1')];
      this.file = new FakeFile({ name, mime: 'application/vnd.google-apps.spreadsheet', spreadsheet: this });
    }
    getId() { return this.file.id; }
    getUrl() { return `https://sheets.example/${this.file.id}`; }
    getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
    insertSheet(n) { const s = new FakeSheet(n); this.sheets.push(s); return s; }
    getSheets() { return [...this.sheets]; }
    deleteSheet(s) { this.sheets = this.sheets.filter((x) => x !== s); }
  }

  const root = new FakeFolder('daytrace', null, rootId);
  const props = {};

  const services = {
    DriveApp: {
      getFolderById(id) { const f = items.get(id); if (!(f instanceof FakeFolder)) throw new Error('No folder ' + id); return f; },
      getFileById(id) { const f = items.get(id); if (!(f instanceof FakeFile)) throw new Error('No file ' + id); return f; },
    },
    SpreadsheetApp: {
      create: (name) => new FakeSpreadsheet(name),
      openById(id) { const f = items.get(id); if (!f || !f.spreadsheet) throw new Error('No spreadsheet ' + id); return f.spreadsheet; },
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ content: s, setMimeType() { return this; }, getContent() { return s; } }),
    },
    Utilities: {
      base64Decode: (b64) => [...atob(b64)].map((ch) => ch.charCodeAt(0)),
      newBlob: (bytes, mime, name) => ({ bytes, mime, name }),
    },
  };

  /** Path of an item, e.g. "daytrace/2026/2026-12/2026-12-20/x.m4a" */
  function pathOf(item) {
    const parts = [];
    for (let x = item; x; x = x.parent ? items.get(x.parent) : null) parts.unshift(x.name);
    return parts.join('/');
  }

  return {
    services,
    root,
    /** All paths under the daytrace folder (folders end with "/") */
    paths: () => [...items.values()].filter((x) => x !== root && pathOf(x).startsWith('daytrace/'))
      .map((x) => pathOf(x) + (x instanceof FakeFolder ? '/' : '')).sort(),
    file: (path) => [...items.values()].find((x) => x instanceof FakeFile && pathOf(x) === path) || null,
    spreadsheet: () => [...items.values()].find((x) => x instanceof FakeFile && x.spreadsheet && pathOf(x).startsWith('daytrace/'))?.spreadsheet || null,
    /** Rows of a tab as objects keyed by the header */
    rows(tabName) {
      const ss = this.spreadsheet();
      const sheet = ss && ss.getSheetByName(tabName);
      if (!sheet || sheet.getLastRow() < 1) return [];
      const [header, ...rest] = sheet.data.slice(0, sheet.getLastRow());
      return rest.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] === undefined ? '' : r[i]])));
    },
    tabNames() { return (this.spreadsheet()?.getSheets() || []).map((s) => s.name); },
  };
}

export const FAKE_PASSWORD = 'acorn-bison-cedar-delta-ember-fable';

/** Load the real Code.gs against the fake services */
export async function createFakeScript({ folderId = 'FOLDER_DAYTRACE', password = FAKE_PASSWORD, configured = true } = {}) {
  const src = await (await fetch('../apps-script/Code.gs', { cache: 'no-store' })).text();
  const code = configured
    ? src.replace("'PASTE_FOLDER_ID_HERE'", JSON.stringify(folderId)).replace("'PASTE_PASSWORD_HERE'", JSON.stringify(password))
    : src;
  const env = makeEnv(folderId);
  const s = env.services;
  // eslint-disable-next-line no-new-func
  const script = new Function('DriveApp', 'SpreadsheetApp', 'LockService', 'PropertiesService', 'ContentService', 'Utilities',
    `${code}\nreturn { doPost: doPost, doGet: doGet };`)(s.DriveApp, s.SpreadsheetApp, s.LockService, s.PropertiesService, s.ContentService, s.Utilities);

  const fake = {
    env,
    offline: false,
    requests: [],
    call(payload) {
      const out = script.doPost({ postData: { contents: JSON.stringify(payload) } });
      return JSON.parse(out.getContent());
    },
  };
  fake.transport = async (payload) => {
    await new Promise((r) => setTimeout(r, 5)); // like a network round trip
    if (fake.offline) throw new Error('No connection to Google (offline?)');
    fake.requests.push(JSON.parse(JSON.stringify(payload)));
    return fake.call(payload);
  };
  return fake;
}
