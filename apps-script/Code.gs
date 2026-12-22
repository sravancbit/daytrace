/* =========================================================================
   DayTrace backup — Google Apps Script (runs in YOUR Google account).

   Receives backups from the DayTrace app and writes them to your Drive:
     daytrace/                                  (the folder you choose below)
       DayTrace data                            Google Sheet, all days
                                                  tabs: Entries, Answers, Voice notes
       2026/2026-12/2026-12-20/                 one folder per day
         2026-12-20_day-log.json                that day's answers + notes
         2026-12-20_08-15-32_voice-note_a1b2c3.m4a   recordings
                                                  (Drive description = the note's text)
       reports/                                 medication reports (DayTrace Report tab)
         2027-01-01_19-30_doctor-sheet.html

   Setup: see apps-script/SETUP.md. Fill in the two values in CONFIG,
   then Deploy → New deployment → Web app (Execute as: Me; Who has
   access: Anyone). Requests without the right password are ignored.

   Rows are never removed: an edit updates the same row (matched by id),
   a delete fills the "deleted" column.
   ========================================================================= */

var CONFIG = {
  // The ID of your "daytrace" folder: the long code in its link,
  // https://drive.google.com/drive/folders/THIS_PART
  FOLDER_ID: 'PASTE_FOLDER_ID_HERE',
  // The backup password shown in DayTrace → Settings → Backup
  PASSWORD: 'PASTE_PASSWORD_HERE',
  SHEET_NAME: 'DayTrace data',
};

var SCRIPT_VERSION = 2; // 2: reports folder

// Sheet tabs and their columns (new columns may be added at the end later)
var TABS = {
  entries: {
    name: 'Entries',
    columns: ['id', 'day', 'time', 'time_set_manually', 'deleted', 'created_at', 'updated_at', 'user_id', 'schema_version', 'backed_up_at'],
  },
  answers: {
    name: 'Answers',
    columns: ['id', 'day', 'time', 'entry_id', 'category', 'category_label', 'item', 'question', 'value', 'value_label',
      'status', 'concern', 'deleted', 'created_at', 'updated_at', 'user_id', 'schema_version', 'backed_up_at'],
  },
  notes: {
    name: 'Voice notes',
    columns: ['id', 'day', 'time', 'entry_id', 'text', 'transcript_original', 'text_source', 'language', 'duration_s',
      'has_recording', 'recording_deleted_on_phone', 'audio_file_name', 'audio_file_url', 'audio_file_id',
      'deleted', 'created_at', 'updated_at', 'user_id', 'schema_version', 'backed_up_at'],
  },
};

// ---------- web entry points ------------------------------------------------

function doGet() {
  return ContentService.createTextOutput('DayTrace backup is running.');
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply({ ok: false, error: 'Bad request' });
  }
  if (!CONFIG.PASSWORD || CONFIG.PASSWORD.indexOf('PASTE_') === 0 || CONFIG.FOLDER_ID.indexOf('PASTE_') === 0) {
    return reply({ ok: false, error: 'The script is not set up yet (FOLDER_ID / PASSWORD).' });
  }
  if (!req || req.password !== CONFIG.PASSWORD) {
    return reply({ ok: false, error: 'Wrong password' });
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(30000); // one backup at a time
  try {
    switch (req.action) {
      case 'ping': return reply({ ok: true, version: SCRIPT_VERSION, sheetUrl: getSpreadsheet().getUrl() });
      case 'upsert': return reply({ ok: true, saved: upsertRows(req.rows || []) });
      case 'audio': return reply(saveAudio(req));
      case 'dayfile': return reply(saveDayFile(req.day, req.content));
      case 'report': return reply(saveReportFile(req.name, req.content));
      default: return reply({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    return reply({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- Drive folders ---------------------------------------------------

function rootFolder() {
  return DriveApp.getFolderById(CONFIG.FOLDER_ID);
}

function childFolder(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

/** daytrace/2026/2026-12/2026-12-20 (created when missing) */
function dayFolder(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) throw new Error('Bad day: ' + day);
  var year = childFolder(rootFolder(), day.slice(0, 4));
  var month = childFolder(year, day.slice(0, 7));
  return childFolder(month, day);
}

function fileInFolder(folder, name) {
  var it = folder.getFilesByName(name);
  return it.hasNext() ? it.next() : null;
}

// ---------- the sheet -------------------------------------------------------

function getSpreadsheet() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (err) { /* deleted: make a new one */ }
  }
  var existing = fileInFolder(rootFolder(), CONFIG.SHEET_NAME);
  var ss = existing ? SpreadsheetApp.openById(existing.getId()) : SpreadsheetApp.create(CONFIG.SHEET_NAME);
  if (!existing) DriveApp.getFileById(ss.getId()).moveTo(rootFolder());
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

/** The tab for a store, with its header row (missing columns are added at the end) */
function getTab(ss, store) {
  var def = TABS[store];
  if (!def) throw new Error('Unknown store: ' + store);
  var sheet = ss.getSheetByName(def.name);
  if (!sheet) {
    sheet = ss.insertSheet(def.name);
    sheet.getRange(1, 1, 1, def.columns.length).setValues([def.columns]);
    sheet.setFrozenRows(1);
    var blank = ss.getSheetByName('Sheet1');
    if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
    return sheet;
  }
  var header = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getValues()[0];
  var missing = def.columns.filter(function (c) { return header.indexOf(c) === -1; });
  if (missing.length) sheet.getRange(1, header.length + 1, 1, missing.length).setValues([missing]);
  return sheet;
}

/**
 * Insert or update rows. rows: [{ store, row: { id, column: value, … } }]
 * Only the columns sent are written, so e.g. a text edit never clears the
 * audio file columns filled in by saveAudio.
 */
function upsertRows(rows) {
  var ss = getSpreadsheet();
  var byStore = {};
  rows.forEach(function (r) { (byStore[r.store] = byStore[r.store] || []).push(r.row); });
  var now = new Date().toISOString();
  var count = 0;
  Object.keys(byStore).forEach(function (store) {
    var sheet = getTab(ss, store);
    var lastCol = sheet.getLastColumn();
    var header = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    var lastRow = sheet.getLastRow();
    var data = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];
    var index = {};
    data.forEach(function (r, i) { index[String(r[0])] = i; });
    var existingRows = data.length;
    var touched = {};
    byStore[store].forEach(function (row) {
      row.backed_up_at = now;
      var i = index[row.id];
      if (i === undefined) {
        i = data.length;
        data.push(header.map(function () { return ''; }));
        index[row.id] = i;
      }
      header.forEach(function (col, c) {
        if (Object.prototype.hasOwnProperty.call(row, col)) data[i][c] = cell(row[col]);
      });
      if (store === 'notes') updateAudioDescription(data[i], header);
      touched[i] = true;
      count++;
    });
    // Write only what changed: updated rows one by one, new rows in one block.
    // Plain-text format: values are stored exactly as sent (no date guessing, no formulas).
    Object.keys(touched).map(Number).filter(function (i) { return i < existingRows; }).forEach(function (i) {
      sheet.getRange(i + 2, 1, 1, lastCol).setNumberFormat('@').setValues([data[i]]);
    });
    if (data.length > existingRows) {
      sheet.getRange(existingRows + 2, 1, data.length - existingRows, lastCol).setNumberFormat('@')
        .setValues(data.slice(existingRows));
    }
  });
  return count;
}

function cell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Keep a recording's Drive description equal to its note's latest text */
function updateAudioDescription(rowValues, header) {
  var fileId = rowValues[header.indexOf('audio_file_id')];
  if (!fileId) return;
  try { DriveApp.getFileById(fileId).setDescription(String(rowValues[header.indexOf('text')] || '').slice(0, 4000)); } catch (err) { /* file removed in Drive */ }
}

// ---------- recordings and day files ---------------------------------------

/**
 * req: { note_id, day, file_name, mime, base64, description }
 * Saves the recording in its day folder (once: a retry finds the same
 * file) and fills the note's audio columns in the sheet.
 */
function saveAudio(req) {
  if (!/^[\w.+-]+$/.test(req.file_name || '')) throw new Error('Bad file name');
  var folder = dayFolder(req.day);
  var file = fileInFolder(folder, req.file_name);
  if (!file) {
    var blob = Utilities.newBlob(Utilities.base64Decode(req.base64), req.mime || 'application/octet-stream', req.file_name);
    file = folder.createFile(blob);
  }
  upsertRows([{ store: 'notes', row: {
    id: req.note_id, has_recording: 'true',
    audio_file_name: req.file_name, audio_file_url: file.getUrl(), audio_file_id: file.getId(),
  } }]);
  // After the row update (which copies the sheet's text), so the text sent now wins
  file.setDescription(String(req.description || '').slice(0, 4000));
  return { ok: true, fileId: file.getId(), url: file.getUrl() };
}

/** Writes (or rewrites) 2026-12-20_day-log.json in the day's folder */
function saveDayFile(day, content) {
  var folder = dayFolder(day);
  var name = day + '_day-log.json';
  var file = fileInFolder(folder, name);
  if (file) file.setContent(content);
  else file = folder.createFile(name, content, 'application/json');
  return { ok: true, fileId: file.getId() };
}

/**
 * Writes (or rewrites) a report file in daytrace/reports/, e.g.
 * 2027-01-01_19-30_doctor-sheet.html. The name is checked so nothing can
 * be written anywhere else.
 */
function saveReportFile(name, content) {
  var m = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}_[a-z-]+\.(html|json|txt)$/.exec(name || '');
  if (!m) throw new Error('Bad report file name');
  var types = { html: 'text/html', json: 'application/json', txt: 'text/plain' };
  var folder = childFolder(rootFolder(), 'reports');
  var file = fileInFolder(folder, name);
  if (file) file.setContent(String(content || ''));
  else file = folder.createFile(name, String(content || ''), types[m[1]]);
  return { ok: true, fileId: file.getId(), url: file.getUrl() };
}
