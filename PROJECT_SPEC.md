# DayTrace – Medication Effects Journal

Living spec. Every agreed decision is recorded here; it becomes the basis of the final "master prompt".

## Working agreement
- Build in MVPs; move to the next MVP only once the current one works as expected.
- Within an MVP, go step by step: discuss the step's spec, get owner approval, then build.
- Do not assume — ask the owner (business owner) for any product decision.

## Product pivot (agreed before Step 2 build)
Capture is split into two simple ways instead of AI-interpreting free speech:
1. **Category selections**: every category is captured by tapping from fixed options.
2. **Voice notes (optional)**: spoken, converted to text and stored as text, for later use (e.g. MVP2 summaries).

Sub-decisions of the pivot are pending (see Open questions). The build plan below will be re-numbered once they're settled.

## MVP1 build plan (before pivot re-numbering)
| # | Step | Status |
|---|------|--------|
| 0 | Foundations (platform, hosting, storage, privacy) | Decided |
| 1 | Category definitions & value scales | Decided |
| 2 | App skeleton + hosting, opens on phone | **Done** (owner accepted; 29 automated tests pass) |
| 3a | Tap-based question flow saved on device | Built; tests pass locally and live. Owner phone test pending |
| 3b | Voice notes (Apple speech → keyboard dictation → Gemini), audio kept | Built (🎤, note cards, delete old recordings, Gemini key placeholder); 126 automated tests pass. Owner phone test pending |
| 3c | Automatic Google Drive backup (Apps Script → Sheet + date-wise folders) | Built; 148 automated tests pass (real script run against a fake Drive). Owner setup + phone test pending |
| R | Medication report (Report tab: doctor sheet, my analysis, copy/paste AI, Drive copy) | Built; 167 automated tests pass. Dry run on owner data 26 Dec; final run 1 Jan evening |
| 4 | ~~AI categorization of logs~~ (likely dropped from MVP1 by pivot) | – |
| 5 | "Missing info" prompts at log time | – |
| 6 | Calendar view retrieval | Built (Daily tile + repeatable cards, edit / re-time / delete); 105 automated tests pass. Owner phone test pending |
| 7 | Voice date search | – |
| 8 | Daily check-in reminder at user-set time | – |
| 9 | Settings + export/backup | – |
| 10 | MVP1 acceptance test + updated master prompt | – |

## Step 0 decisions
| Topic | Decision |
|-------|----------|
| Platform | Web app first (HTML), iOS later |
| Mobile access | Test on phone via a URL AND make small edits from phone: code in GitHub, hosted free on GitHub Pages |
| Repo | Public GitHub repo named `daytrace` (free GitHub Pages). Owner creates the empty repo; code pushed from the PC. No personal data or keys in the code |
| Data storage | On-device only (browser storage / IndexedDB) for MVP1, with export for backup. Cloud sync revisited for iOS / MVP2 |
| Speech-to-text | Free browser Web Speech API (Safari iOS, Chrome). Behind a swappable "speech provider" layer → Whisper/Deepgram later |
| AI | Gemini API free tier approved by owner (OK with free-tier data terms). After the pivot, likely not needed in MVP1; kept for MVP2. Claude Pro / Gemini Pro chat subscriptions do not include API access |
| Daily reminder | Web MVP: in-app prompt when app is opened after the set time. True push notifications in the native iOS app |
| Users | Single user (owner only), no login, for MVP1 and MVP2 |
| Medication | One medication, once per day |

## Code quality requirement
- Code must be clearly segregated, readable and easy to edit, so the owner can understand it later or hand it to another developer.
- Plain HTML/CSS/JavaScript, no framework, no build step: editable directly on GitHub from a phone.
- One file per job, all category definitions in a single editable file (categories.js), comments explaining "why", a README.

## Step 1 decisions (categories)
- Multiple logs/day: every value kept with its timestamp (a timeline). A category is "captured for the day" once it has at least one value.
- "Missing" means missing for the day so far.
- Wear-off: not asked until end of day (typically 8–10 h after medication; medication is taken early morning).
- Medication time (and sleep): asked first thing each morning if not yet logged.
- Autistic traits: missing ones asked only once, in the end-of-day check-in (keeps effort low).
- "Skipped today" medication days serve as the unmedicated baseline for later comparison (MVP2).
- Owner context: also has high-functioning autism; wants to track whether autistic traits increase as ADHD symptoms become better controlled.

| Category | Values |
|---|---|
| a. Starting tasks | 1 Couldn't start · 2 Very hard · 3 Took effort · 4 Fairly easy · 5 Effortless |
| b. Focus feel | Scattered · Easily distracted · Mostly focused · Locked in · Hyperfocused (stuck) |
| c. Physical & sensory | Overall: None · Mild · Noticeable · Strong. Symptom tags (multi-select): appetite loss, dry mouth, headache, racing heart, jittery, tired/sleepy, stomach upset, sound/light sensitivity, jaw clenching, sweating, dizziness, skin picking/nail biting/tics, other |
| d. Mood & affect | Low/sad · Flat/numb · Tearful · Irritable · Anxious · Neutral · Good · Elevated/wired |
| e. Wear-off feel | Not yet · Smooth/gradual · Noticeable dip · Crash/rebound + approx time |
| f. Medication time | Clock time, or "Skipped today" |
| g. Sleep (last night) | Quality 1–5 + approx hours |
| h. Appetite | Normal · Reduced · Skipped a meal · Had to force myself to eat |
| i. Autistic traits | Each rated Less than usual · Usual · More than usual: sensory sensitivity, need for routine/transitions, social energy, masking effort, repetitive thoughts/stimming. Overload events: None · Close to overload · Shutdown · Meltdown |

## Step 2 decisions (skeleton)
- App name: **DayTrace**.
- Calm, low-stimulation, minimalistic UI; muted colours, large tap targets, no flashy animation; follows phone light/dark mode.
- Three screens with bottom tabs: Log · Calendar · Settings.
- Installable via Add to Home Screen (PWA manifest + icon).
- Folder layout approved (index.html, manifest.json, README.md, css/, js/app.js, js/config/categories.js, js/storage/, js/speech/, js/screens/). js/ai/ deferred if AI is dropped from MVP1.

## Pivot decisions
- Gemini stays in MVP1 as a **speech-to-text option**, used only when necessary; its output also serves as test-bed data for later MVPs.
- Capture must have **minimum friction and minimum taps**. No start/splash/intro screens or other unnecessary screens.
- A log can be only a voice note, with no selections.
- Voice date search stays in MVP1.

## Capture flow decisions
- App opens straight onto the Log screen. Taps auto-save (no Save button). Taps within 5 minutes are grouped into one entry.
- Missing categories first; morning items (medication, sleep) and evening items (wear-off, autistic traits) surface at the right time.
- Tap a selected value again to undo; tap the time to back/future-date.
- Always-visible mic button; a log can be voice-only.
- **Skip** button always present on every question.
- **Back** button to return to the previous question.
- **"All questions" view**: every question on one pane, to review/change answers.
- **Medication time**: tappable time values shown on screen, never a dropdown.

## Step 3 decisions (logging)
Step 3 is split: **3a** tap-based question flow saved on device · **3b** voice notes · **3c** Google Drive backup.

- **Up to 4 questions per screen** (consistent). Follow-ups (sleep hours, symptoms, wear-off time) appear inline under their question and don't count toward the 4. Autistic traits = 6 questions → screens of 4 + 2. Screen auto-advances when every question on it is answered or skipped. Footer: ‹ Back (previous screen) · Next › (moves on; unanswered count as skipped).
- **Evening** (wear-off, autistic traits) starts at 6 PM, or 8 hours after the logged medication time if earlier. 6 PM default will be changeable in Settings.
- Medication "Not taken today" → wear-off not asked that day.
- Wear-off "Not yet" does not count as captured; it is asked again later.
- **Skip** (per question): the question keeps coming back every time questions are shown that day, always **at the end**. **Not today** (per question): not asked again that day.
- "All done for now" screen: **Check in again** (re-asks the anytime questions as new timeline readings) and **Answer skipped (N)**.
- **All view**: every question on one pane, showing the latest answer; tapping a different value **corrects** it, tapping the selected value removes it.
- Physical symptoms: multi-select with Done; only asked if physical ≠ None.
- Sleep hours: ≤4 · 5 · 6 · 7 · 8 · 9+. Wear-off time: hour tiles 12 PM–11 PM, with option to show other hours.
- Change entry time: tap the time → Day (Yesterday · Today · Tomorrow · Other date) → hour tiles → :00 :15 :30 :45. Applies to the current check-in.
- Tapping a selected answer again removes it. Whole entries are deleted from the Calendar (Step 6).

### Step 3a follow-up changes (owner feedback after first phone test)
- "All done" screen has ‹ Back to the last question screen. (Done)
- Skip / Not today styled as outlined buttons. (Done)
- "Check in again" keeps asking the 5 anytime questions (starting tasks, focus, mood, physical, appetite); make this obvious on the button, and show "Answer skipped" as a smaller secondary option.

## Question frequency (owner decision, replaces the per-check-in card layout below)
Two kinds of questions:
1. **Once a day** — answered once, can only be **edited**: Medication time, Sleep (+hours), Wear-off (+time), the 6 Autistic traits.
   Shown together in one **"Daily" tile**. The time an answer was recorded is stored in the backend but NOT shown. Only an **Edit** option.
2. **Repeatable** — can be answered several times a day with different answers: Starting tasks, Focus, Mood, Physical (+symptoms), Appetite.
   Shown **one card per time they were answered**, with the time. Each card has **Edit**. A separate **Answer again** button adds a new set.
- Each category has `frequency: 'daily' | 'repeatable'` in categories.js.
- Editing/deleting/re-timing a repeatable card affects only its repeatable answers, never the once-a-day ones recorded at the same moment.
- Collapsed tiles/cards still show concerns (adverse answers) first, with Show all.

## Step 6 (pulled forward, before 3b): Calendar + day timeline
- Month grid to pick a day (dots on days with entries) + ‹ › arrows to step day by day.
- Day view = timeline of check-ins with time. Two actions always visible: **Check in again** and **Update answers**.
- Each check-in card is collapsed by default, showing primarily **adverse answers** (e.g. traits "More than usual", stimming more); expand to see all answers.
- Each check-in card has a visible **Update answers** button: opens that check-in's own answers (that timeframe) for editing; the day's **skipped questions are shown last** so they can be answered into that check-in. From there: change its time, delete it (with confirmation).
- "Not captured yet" list at the bottom of the day.
- **Check in again** on a past day asks the time first (tile picker), then asks the 5 anytime questions as a back-dated check-in.
- Today's timeline is also shown under "All done for now" on the Log screen.
- **Adverse answers** (approved; flags live in categories.js):
  Medication: Not taken · Sleep: 1–2, hours ≤4 or 5 · Starting tasks: 1–2 · Focus: Scattered, Easily distracted, Hyperfocused ·
  Mood: Low/sad, Flat/numb, Tearful, Irritable, Anxious, Elevated · Physical: Noticeable, Strong (+ their symptoms; Mild not flagged) ·
  Appetite: Reduced, Skipped a meal, Forced · Wear-off: Noticeable dip, Crash/rebound ·
  Traits: "More than usual" for sensory, routine, masking, repetitive; "Less than usual" for social energy · Overload: Close, Shutdown, Meltdown.
- Collapsed card shows adverse answers (or "No concerns · N answers"); expand shows all.

## Voice decisions
- Raw audio recordings kept on the device (test-bed data), with a setting to delete old recordings.
- Speech-to-text order: (1) browser speech recognition, which on iPhone Safari is Apple's own dictation engine; (2) iOS keyboard dictation (Siri dictation mic) into the note's text box as a manual fallback; (3) Gemini, automatically if (1) fails and via a manual "re-transcribe with Gemini" button.
- A web page cannot call Siri directly. The native iOS app (later) will use Apple's Speech framework.
- To test on the phone in Step 3: speech recognition in home-screen (standalone) mode, and recording audio at the same time as live recognition.

### Step 3b decisions (owner, voice notes)
1. Phone check first: a test on check.html shows whether the iPhone home-screen app can record audio AND run Apple dictation at the same time. If not: record first, then text via keyboard mic (or Gemini later).
2. 🎤 button in the Log screen's top bar (reachable from every question screen and "All done").
3. Tap to start, tap to stop, 3-minute limit. Text appears in an editable box and auto-saves (no Save button). Typing a note is also possible.
4. Each note is its own card in "Through the day" with its time, **Edit**, and **▶ Play** if a recording exists. Notes are never flagged as concerns.
5. (a) A note made within 5 minutes of tapped answers joins that check-in (same entry) but is still shown as its own note card.
6. Gemini: only a **placeholder** for the API key in Settings (stored on the device only). No Gemini call is built until the owner adds a key and testing shows it is needed.
7. Dictation language: **English (India)** (`en-IN`).
8. Setting to **delete old recordings** is included in Step 3b (text notes are kept).

**Phone test results (iPhone, home-screen app):** recording + dictation together works, but only once if the microphone is released after each note; dictation-only and record-only did not work. Keeping ONE microphone stream open and reusing it works every time, including after leaving the app and coming back.
**Owner decision (option a):** the app opens the microphone on the first 🎤 tap and keeps it open while DayTrace is open; iPhone shows its orange microphone dot meanwhile. Recording itself happens only between 🎤 and Stop. If the phone ends the microphone, the app asks for it again.
- The original dictated text is kept unchanged (`transcript_original`) next to the editable text, as test-bed data for later MVPs.

- **One question per screen**: tapping an answer saves it and auto-advances to the next missing question. "All done for now" when nothing is missing.
- **Skip = "Not now"**: the skipped question comes back in the end-of-day check-in.
- **Medication time**: hour-only tiles from 6 AM to 7 PM (no minutes). Hours after 7 PM are collapsed (medication is not recommended at night), with an option to expand them. Plus "Skipped (not taken)".

## Data model (approved)
- Local database: IndexedDB on the device (works offline).
- Records: **Entry** (check-in moment; taps within 5 min grouped), **Answer** (one record per answered/skipped question: category, item, value id, status), **Voice note** (transcript, transcript_source apple/gemini/typed, audio_id, duration), **Audio** (raw recording blob).
- Values stored as stable option ids; labels and numeric scores added at export.
- Every record: unique id, `user_id`, ISO timestamp with timezone offset, `day`, `created_at`, `updated_at`, `deleted` (soft delete) — ready for cloud sync.
- Skips recorded as `status: "skipped"`.
- **Day boundary = midnight** (regular calendar day).
- Exports (Step 9): JSON (full), CSV one-row-per-answer, CSV one-row-per-day.

## Scaling principle (owner requirement)
- Always build as if multiple users will use the app: every record carries `user_id`; no single-user assumptions in code or data.
- Only real authentication (login) is deferred to a later MVP.

## Backup (owner requirement)
- Data must be backed up **immediately and automatically**, with no user action.
- **Destination: owner's Google Drive** (no new provider). Supabase rejected. Audio recordings also backed up to Google Drive.
- **Method: Google Apps Script bridge.** A small script deployed in the owner's Google account receives each change from the app and writes it to Sheets/Drive. Fully hands-free after one-time setup. Script URL + shared secret are entered in app Settings, never in code.
- **Format: Google Sheet "DayTrace data"** (tabs: Entries, Answers, Voice notes; one row per answer) **plus Drive folder "DayTrace/audio"** for recordings.
- App saves on device first, syncs immediately in the background, retries automatically when offline.
- Sync code sits behind a swappable "backup provider" layer.
- Owner briefly considered in-app Google sign-in, then **reconfirmed the Apps Script method** for Step 3c.
- Target: the owner's existing Drive folder **"daytrace"** (its folder ID goes only into the Apps Script in the owner's account, never into this public repo).

### Step 3c decisions (owner)
1. Setup: owner pastes the provided Apps Script once; web app accepts requests from anyone but ignores any without the shared password.
2. **Drive layout is date-wise** (names double as metadata):
   ```
   daytrace/
     DayTrace data            (Google Sheet, all days: Entries, Answers, Voice notes)
     2026/2026-12/2026-12-20/
       2026-12-20_day-log.json                      (that day's answers + notes, rewritten on every change)
       2026-12-20_08-15-32_voice-note_a1b2c3.m4a    (date_time_type_id; Drive description = the note's text)
   ```
   Year › Month › Day folders; one master sheet for analysis plus a readable day file per day folder;
   recording names `date_time_voice-note_id` (hyphens, no ':'); the note's text is set as the file's Drive description (searchable).
3. Sheet: one row per record, ids + readable labels; edits update the same row; deletes fill a "deleted" column (row kept).
4. First connect backs up everything already on the phone.
5. Each recording is its own file. Deleting old recordings on the phone never touches Drive copies, and the phone refuses to delete a recording not yet backed up.
6. Backup runs while the app is open (iPhone has no background running for web apps); anything pending goes next time it opens.
7. Settings shows "Last backed up … · N waiting" + "Back up now"; the Log screen warns only if backup has failed for more than a day.
8. Restore from Drive: not in 3c (later Settings/export step).
- ⚠️ **REVISIT LATER (owner request):** Apps Script is per-user. When real login / multi-user arrives, replace it with in-app Google sign-in or a proper backend.

## Medication report (first run: evening of 1 Jan) — owner decisions
Personal health details (the owner's questions, what was noticed) are entered in the app only and NEVER written into this public repo.

Two outputs from one run:
1. **Doctor talking points**: bullet points only (no prose), English, short enough to cover in **10–15 minutes at most**. **No medication details in the header** (too private to share): only the period and the number of days logged.
2. **Self-analysis baseline**: per-question day strips, time-of-day patterns, data completeness; saved as a snapshot (vacation fortnight) for comparison with later weeks.

Doctor talking points order (owner):
1. **How it helped first**: task initiation and other positive effects that held up.
2. **Stimming / autistic traits**: concerns listed first in this section.
3. **Wear-off**: what happens when the medication wears off, as its own section.
4. **Physical effects**: sleep, appetite, symptoms.
5. Notes are **merged into sections 1 and 2** wherever they relate ("earlier X, now Y"); only notes that fit nowhere get a short "Also noticed" list.
6. **Questions for the doctor**: the owner's own questions (typed into the app) plus any questions or worries found in the notes; the owner rechecks on 1 Jan that each is still valid.

Rules:
- Numbers and trend labels come from fixed rules in the app (Steady–good, Steady–concern, Improving, Worsening, No significant change); unchanged items get one line, "no significant deviation".
- **Before-medication comparison = option (b)**: the answers themselves already compare against before medication (e.g. "More than usual"); "Usual" counts as no change. The first days are NOT a baseline (the effect starts on day 1).
- **Fewer than 4 days of data is never silently dropped**: if what was logged is pronounced (e.g. strong/adverse answers), it goes to a "Check before leaving out" list for the owner to decide.
- **AI = manual copy/paste (owner choice, no API key)**: the app builds the exact prompt plus data; the owner pastes it into the Gemini or Claude app, then pastes the reply back. If no reply is pasted, the report still works without AI (notes listed by date).
- Output = **(a)** report page in the app, saved as PDF via the share sheet, plus a copy in Drive `daytrace/reports/`.
- Built-in rules for the owner to confirm at the dry run (all in `js/config/report-config.js`):
  - Days logged as "Not taken today" are left out of the trends; they are listed in My analysis.
  - The following are always listed with their dates, however rare: meltdown or shutdown, wear-off crash, "Strong" physical effects, "Couldn't start", sleep "Very poor", tearful.
  - Without an AI reply, notes go under a section by keywords; questions are sentences ending in "?".
- Schedule: **dry run on 26 Dec** with the first week of data; final run on the evening of 1 Jan (data up to and including 1 Jan); appointment on 2 Jan.

## Testing targets
- Windows desktop (Chrome/Edge) and iOS.
- iOS testing during MVP1 = **home-screen web app** (option a). Native wrapper (Capacitor) considered after MVP1 acceptance.

## Repo
- https://github.com/sravancbit/daytrace (public; owner briefly made it private, reverted because free GitHub Pages needs public). Commits use the GitHub no-reply address so no personal email is public.
