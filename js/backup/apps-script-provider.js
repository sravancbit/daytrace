/* =========================================================================
   apps-script-provider.js — sends backups to the owner's Google Apps Script
   (apps-script/Code.gs), which writes them to Google Drive / Sheets.

   This is the only file that knows about Apps Script. To back up somewhere
   else later (e.g. in-app Google sign-in or a server — see PROJECT_SPEC.md
   "REVISIT LATER"), write another provider with the same four methods:
     ping()                         → { sheetUrl }
     upsert(rows)                   rows: [{ store, row }]
     uploadAudio({ note_id, day, file_name, mime, base64, description })
     writeDayFile(day, content)
     saveReportFile(name, content)  → daytrace/reports/<name>

   Requests are sent as text/plain (no CORS preflight), which Apps Script
   web apps accept. In test mode the tests supply a stand-in instead of the
   network (window.DAYTRACE_FAKE_BACKUP, see tests/fakes/).
   ========================================================================= */

function fakeTransport() {
  if (window.DAYTRACE_FAKE_BACKUP) return window.DAYTRACE_FAKE_BACKUP;
  const testMode = new URLSearchParams(location.search).get('db') === 'test';
  if (testMode && window.parent !== window) return window.parent.DAYTRACE_FAKE_BACKUP || null;
  return null;
}

async function send(url, payload) {
  const fake = fakeTransport();
  if (fake) return fake(payload);
  let res;
  try {
    res = await fetch(url, { method: 'POST', body: JSON.stringify(payload), redirect: 'follow' });
  } catch (e) {
    throw new Error('No connection to Google (offline?)');
  }
  if (!res.ok) throw new Error(`Google replied with error ${res.status}`);
  try {
    return await res.json();
  } catch (e) {
    throw new Error('Unexpected reply from the script (check the web address and that it is deployed for "Anyone")');
  }
}

export function createAppsScriptProvider({ url, password }) {
  async function call(action, data = {}) {
    const reply = await send(url, { password, action, ...data });
    if (!reply || !reply.ok) throw new Error((reply && reply.error) || 'Backup failed');
    return reply;
  }
  return {
    name: 'Google Drive (Apps Script)',
    ping: () => call('ping'),
    upsert: (rows) => call('upsert', { rows }),
    uploadAudio: (data) => call('audio', data),
    writeDayFile: (day, content) => call('dayfile', { day, content }),
    saveReportFile: (name, content) => call('report', { name, content }),
  };
}
