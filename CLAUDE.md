# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

DayTrace: a calm, low-stimulation ADHD medication-effects journal. Plain HTML/CSS/ES-module JS, **no build step, no dependencies**. It is hosted on GitHub Pages from `main` (https://sravancbit.github.io/daytrace/), and the owner uses it as an iPhone home-screen web app and on Windows desktop.

`PROJECT_SPEC.md` is the living spec. Every owner decision is recorded there and it becomes the final "master prompt". Read the relevant section before changing behaviour, and record new decisions there.

## Working agreement (owner's standing rules)

- Build step by step: propose each step's spec, get the owner's approval, then build. Don't assume product decisions; ask the owner.
- Keep code clearly separated, readable and easy to edit. Each file starts with a header comment explaining its role; keep that style.
- Write critical tests for each step and run them yourself, including on the live site after pushing.
- Every record carries `user_id`, because the app is designed for multiple users; only authentication is deferred.
- Zero extra spend: free tiers only.
- **The repo is public.** Never commit:
  - the owner's personal health details (their doctor questions, symptoms, medication)
  - their Drive folder ID
  - backup URLs, passwords or API keys

  These are entered in the app's Settings or Report tab and stored on the device. `apps-script/Code.gs` keeps its `PASTE_…` placeholders.
- Commit as `sravancbit <sravancbit@users.noreply.github.com>` (the GitHub no-reply address).

## Commands (Windows; nothing to install)

```powershell
# Local server on http://localhost:8080 (serves .gs/.md as text)
powershell -ExecutionPolicy Bypass -File tools\serve.ps1

# Run all tests in headless Edge (server must be running); prints PASS/FAIL per test and a SUMMARY line
powershell -ExecutionPolicy Bypass -File tools\run-tests.ps1

# Run a subset: ?grep= matches test names, case-insensitive. Names are prefixed [2], [3a logic], [3a data],
# [3a screen], [6 calendar], [3b voice], [3c backup], [report]
powershell -ExecutionPolicy Bypass -File tools\run-tests.ps1 -Url "http://localhost:8080/tests/?grep=[report]"

# Against the live site, after pushing; allow about a minute for Pages to update
powershell -ExecutionPolicy Bypass -File tools\run-tests.ps1 -Url https://sravancbit.github.io/daytrace/tests/
```

Python is not installed. Use Edit, sed or PowerShell for file changes.

## Architecture

**Screens and routing.**
- `js/app.js` maps `#hash` routes to modules in `js/screens/` (log, calendar, report, settings).
- Each screen exports `render(container)` and optionally `leave()`, which is called before switching. Adding a tab means adding to both `ROUTES` in `app.js` and the tab bar in `index.html`.
- Screens keep a module-level state object, serialise async work through a `run()` promise chain, and redraw via `draw()`. Clicks are delegated through `data-action` attributes.

**Config drives behaviour. Edit config, not logic, to change what is asked or reported.**
- `js/config/categories.js`: every question and answer option. Option `id`s are permanent storage keys. `adverse: true` marks a concern. `frequency` is `daily` (answered once, then edited) or `repeatable`.
- `js/config/app-config.js`: app-wide numbers.
- `js/config/report-config.js`: every report rule (trend thresholds, measures, sections, wording).

**Pure logic (no DOM, no DB, unit-tested):**
- `js/logic/questions.js` flattens categories into "units": group items become `category.item` keys, and follow-ups become their own units with `parentKey`.
- `js/logic/day-view.js` builds the Daily tile and the "Through the day" cards.
- `js/report/analysis.js` and `doctor-sheet.js` turn days into trend labels and doctor bullets.
- `js/logic/time.js` provides `now()`. Always use it instead of `new Date()`; tests fix the clock.

**Storage.**
- `js/storage/db.js` wraps IndexedDB (version 3). Stores: `entries`, `answers`, `notes` (indexed by `day`), plus `audio` (Blobs), `meta` and `backup`. It exposes `onWrite` change hooks.
- `js/storage/repository.js` holds the data model:
  - Taps within 5 minutes share one entry.
  - Deletes are soft (`deleted: true`), except raw audio.
  - Times are local ISO strings with offset, plus `created_ms` for ordering.
  - Settings live in `meta` under `setting:<name>` via `getSetting` and `setSetting`.

**Voice.** `js/speech/voice-recorder.js` runs MediaRecorder and `webkitSpeechRecognition` (en-IN) together. It deliberately keeps **one microphone stream open** while the app is open: an iPhone finding, because the mic can't be re-acquired once released.

**Backup.**
- `js/backup/backup.js` detects changes by a per-record fingerprint and auto-syncs after writes, on start, when back online and when the app becomes visible.
- `apps-script-provider.js` is the only file that knows the transport. It POSTs `text/plain` JSON to the owner's Apps Script web app (`apps-script/Code.gs`, set up with `SETUP.md`).
- The script writes:
  - a master Sheet
  - date-wise `YYYY/YYYY-MM/YYYY-MM-DD/` folders with day files and recordings
  - `reports/`
- Changing `Code.gs` means the owner must redeploy it, and `SCRIPT_VERSION` should be bumped. Apps Script is a known stopgap until real login arrives.

**Report tab** (medication report; see "Medication report" in the spec):
- Numbers and trend labels come only from fixed rules in the app.
- The optional AI step is a manual copy and paste (`js/report/ai-prompt.js` builds the prompt and parses a marker-delimited reply). The AI only rewrites notes; it never supplies numbers.
- Doctor-sheet output must not contain medication details.

## Testing conventions

- `tests/index.html` loads the app at phone size in an iframe in **test mode**: `index.html?db=test&now=<ISO>`. Test mode uses the separate `daytrace-test` database and a fixed clock, so tests never touch real data.
- Helpers are in `tests/helpers.js`:
  - `loadApp(hash, {now, fresh})` loads the app.
  - `tap`, `act` and `waitFor` drive the screens.
  - `readStore` reads a store.
  - To seed data, configure `db` to `APP_DB` in the test page, write records, then `loadApp(..., { fresh: false })`.
- Stand-ins:
  - `window.DAYTRACE_FAKE_VOICE` replaces speech and recording.
  - `window.DAYTRACE_FAKE_BACKUP` replaces the network. It is set from `tests/fakes/apps-script-fakes.js`, which runs the **real `Code.gs`** against in-memory fake Drive and Sheets.
- Each step has its own `tests/*.tests.js` exporting a list of `{ name, run }`, registered in `tests/tests.js`. New JS files must also be added to the "Every file the page uses loads" test, because GitHub Pages paths are case-sensitive.
- Practice used so far: after writing tests, inject a few deliberate bugs to confirm the tests catch them, then restore the code.
