# DayTrace

A calm, low-friction journal for tracking the effects of ADHD medication (and autistic traits) through the day.
It uses one-tap answers plus optional voice notes. It's a plain web app that opens on a phone and can be added to the home screen.

- **Live app:** https://sravancbit.github.io/daytrace/
- **Product decisions:** see [PROJECT_SPEC.md](PROJECT_SPEC.md)

## Privacy
All logs stay **on the device** (browser storage). Nothing is sent to a server except voice audio sent to Gemini for transcription, and only when the built-in speech recognition fails or you ask for it. The Gemini key is entered in Settings and is never stored in this code.

## Folder layout

| Path | What it does |
|---|---|
| `index.html` | Page shell and bottom tab bar |
| `manifest.json`, `icons/` | Home-screen name and icon |
| `css/styles.css` | All styling. Colours are variables at the top |
| `js/app.js` | Starts the app and switches screens |
| `js/config/categories.js` | **Every question and answer option. Edit here to change what is asked** |
| `js/config/app-config.js` | App-wide numbers (grouping window, medication hours) |
| `js/screens/` | One file per screen: Log, Calendar, Settings |

These folders are added in later steps: `js/storage/` (saving logs on device) and `js/speech/` (speech-to-text: browser engine, then Gemini).

## Editing
There are no build tools. Edit any file, including from the GitHub website or app on a phone, commit, and GitHub Pages republishes in about a minute.

Running it locally needs a web server (the JS modules don't load from a double-clicked file). On Windows, with no installs:
```
powershell -ExecutionPolicy Bypass -File tools\serve.ps1
```
Then open http://localhost:8080/

## Tests
Open **`/tests/`** in any browser: locally at http://localhost:8080/tests/ or live at https://sravancbit.github.io/daytrace/tests/.
It runs every automated check and shows PASS/FAIL per test. The tests live in `tests/tests.js`; add new ones as features are built. Run them before and after every change.

## Rules for changing categories
- Labels can be renamed any time.
- **Never change an `id`** once logs exist. Add a new option instead.
