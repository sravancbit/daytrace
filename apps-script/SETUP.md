# DayTrace — set up Google Drive backup (one time, about 10 minutes)

DayTrace backs up to **your own Google Drive** through a small script that runs in
**your Google account**. Nobody else's server is involved.

Easiest on a **computer**. You'll need your iPhone for steps 1 and 9.

---

## 1. Get the password from DayTrace (iPhone)

DayTrace → **Settings** → **Backup to Google Drive** → step 1 shows a password made of
six words, e.g. `maple-river-cloud-seven-anchor-tulip`. Keep that screen handy: you'll
type it into the script in step 5.

## 2. Check your folder is private

In Google Drive, right-click your **daytrace** folder → **Share** → under
*General access* it must say **Restricted** (not "Anyone with the link").
Your journal and recordings will be stored here.

## 3. Copy the folder ID

Open the folder. Its address looks like

`https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz?usp=sharing`

The **folder ID** is the part after `/folders/` and before `?`.

## 4. Create the script

1. Go to <https://script.google.com> and click **New project**.
2. Click *Untitled project* at the top and name it **DayTrace backup**.
3. Delete the sample code in `Code.gs`.
4. Open <https://raw.githubusercontent.com/sravancbit/daytrace/main/apps-script/Code.gs>,
   select all (Ctrl+A), copy, and paste it into `Code.gs`.

## 5. Fill in the two values

Near the top of the script:

```js
var CONFIG = {
  FOLDER_ID: 'PASTE_FOLDER_ID_HERE',   // ← your folder ID from step 3
  PASSWORD: 'PASTE_PASSWORD_HERE',     // ← the six-word password from step 1
```

Replace the text between the quotes (keep the quotes). Save with **Ctrl+S**.

## 6. Deploy it as a web app

1. **Deploy** (top right) → **New deployment**.
2. Click the gear ⚙ next to *Select type* → **Web app**.
3. Description: `DayTrace backup`
4. **Execute as: Me**
5. **Who has access: Anyone**
   (DayTrace can't sign in to Google, so the script must accept the request; it ignores
   every request that doesn't carry your password.)
6. Click **Deploy**.

## 7. Allow access

Google asks you to authorize the script:

1. **Authorize access** → choose your Google account.
2. You'll see *"Google hasn't verified this app"*. That's expected: it's your own script,
   not a published app. Click **Advanced** → **Go to DayTrace backup (unsafe)**.
3. **Allow**. The script can now create the sheet and folders in your Drive.

## 8. Copy the web app address

After deploying you get a **Web app URL** ending in `/exec`, e.g.
`https://script.google.com/macros/s/AKfy…/exec`. Copy it.

(Use this `/exec` address, not the one ending in `/dev`.)

## 9. Connect DayTrace (iPhone)

1. Get the address onto your iPhone, e.g. email it to yourself and copy it from there.
2. DayTrace → **Settings** → **Backup to Google Drive** → step 3: paste the address.
3. Tap **Connect**.

You should see **"Connected and backed up"**. In your daytrace folder you'll find:

```
daytrace/
  DayTrace data                       (sheet: Entries, Answers, Voice notes)
  2026/2026-12/2026-12-20/
    2026-12-20_day-log.json
    2026-12-20_08-15-32_voice-note_a1b2c3.m4a
```

From now on everything backs up by itself while DayTrace is open.

---

## Updating the script later

If DayTrace ever needs a new version of the script: paste the new code, save, then
**Deploy → Manage deployments → ✎ (edit) → Version: New version → Deploy**.
The web app address stays the same, so nothing changes on the phone.

## If something goes wrong

| DayTrace says | What to do |
|---|---|
| *Wrong password* | The PASSWORD in the script must match Settings step 1 exactly. Fix it, save, and deploy a **new version** (see above). |
| *The script is not set up yet* | FOLDER_ID or PASSWORD still says `PASTE_…`. Fill them in, save, deploy a new version. |
| *Unexpected reply from the script* | Check you used the `/exec` address and *Who has access* is **Anyone**. |
| *No connection to Google* | The phone is offline. Backup retries automatically. |

Keep the web app address and the password private: together they allow writing to
your backup.
