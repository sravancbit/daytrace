# DayTrace

A calm, low-friction journal for tracking the effects of ADHD medication (and autistic traits) through the day.
It uses one-tap answers plus optional voice notes. It's a plain web app that opens on a phone and can be added to the home screen.

- **Live app:** https://sravancbit.github.io/daytrace/
- **Product decisions:** see [PROJECT_SPEC.md](PROJECT_SPEC.md)

## Privacy
Everything is saved **on the device** first (browser storage). If backup is set up (Settings), it is copied to **your own Google Drive** through a script in your Google account (see `apps-script/SETUP.md`); nothing goes to any other server. Dictation uses the browser's own speech recognition (on iPhone, Apple dictation, which may process speech on Apple's servers). Gemini is not used yet; Settings only has a placeholder for its key, which is saved on the device and never in this code. The Report tab's optional AI step is copy and paste: nothing is sent unless you paste it into an AI app yourself.

## Folder layout

| Path | What it does |
|---|---|
| `index.html` | Page shell and bottom tab bar |
| `manifest.json`, `icons/` | Home-screen name and icon |
| `css/styles.css` | All styling. Colours are variables at the top |
| `js/app.js` | Starts the app and switches screens |
| `js/config/categories.js` | **Every question and answer option. Edit here to change what is asked** |
| `js/config/app-config.js` | App-wide numbers (grouping window, medication hours) |
| `js/config/report-config.js` | **Every rule of the medication report**: thresholds, which question goes in which section, wording, section order |
| `js/report/` | The report: `analysis.js` (trend per question), `doctor-sheet.js` (talking points), `ai-prompt.js` (copy/paste AI request and reading the reply), `report-data.js` (loading days, saved state) |
| `js/screens/` | One file per screen: Log, Calendar, Report, Settings |
| `js/logic/questions.js` | **Which questions are asked, when, and in what order** (evening rule, skips, follow-ups) |
| `js/logic/day-view.js` | What a day looks like: Daily tile, one card per answer time, concerns (adverse), not captured, editor lists |
| `js/logic/time.js` | Date/time helpers (local day, timezone-aware timestamps) |
| `js/storage/db.js` | Low-level on-device database (IndexedDB) |
| `js/storage/repository.js` | Saving/reading entries and answers (the data model) |
| `js/ui/` | Drawing pieces: one question, the time picker, the day view (tile + cards), voice-note screens, audio playback |
| `js/speech/voice-recorder.js` | Records a voice note and dictates it at the same time; keeps one microphone stream open (iPhone needs this) |
| `js/navigation.js` | Moving between screens with an instruction (e.g. Calendar → Log for "Answer again") |
| `js/boot-check.js` | Shows startup errors on screen instead of a blank page |
| `check.html` | Device check page: what this phone/browser supports |
| `tests/` | Automated tests (open `/tests/`) |
| `tools/` | Local server and test runner for Windows |
| `js/backup/` | Google Drive backup: `backup.js` (what to send, when, retries, status), `apps-script-provider.js` (the only file that knows about Apps Script), `rows.js` (sheet rows, file names, day files), `password.js` |
| `apps-script/` | `Code.gs`, the script you paste into your Google account, and `SETUP.md`, how to set it up |

## Editing
There are no build tools. Edit any file, including from the GitHub website or app on a phone, commit, and GitHub Pages republishes in about a minute.

Running it locally needs a web server (the JS modules don't load from a double-clicked file). On Windows, with no installs:
```
powershell -ExecutionPolicy Bypass -File tools\serve.ps1
```
Then open http://localhost:8080/

## Tests
Open **`/tests/`** in any browser: locally at http://localhost:8080/tests/ or live at https://sravancbit.github.io/daytrace/tests/.
It runs every automated check and shows PASS/FAIL per test. Tests use a **separate test database**, so running them on your phone never touches your real data.

From Windows, with the local server running:
```
powershell -ExecutionPolicy Bypass -File tools\run-tests.ps1
powershell -ExecutionPolicy Bypass -File tools\run-tests.ps1 -Url https://sravancbit.github.io/daytrace/tests/
```
Test files: `tests/tests.js` (Step 2 + runner), `tests/step3-*.tests.js` (logic, data, screen). Add a file per step. Run them before and after every change.

## Rules for changing categories
- Labels can be renamed any time.
- **Never change an `id`** once logs exist. Add a new option instead.
