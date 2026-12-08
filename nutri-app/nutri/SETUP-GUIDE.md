# Nutri — setup guide

Nutri is a private calorie and nutrient tracker. You type what you ate, and Google's free Gemini AI estimates the calories, protein, carbs, fat, fiber, sugar and sodium.

**How it stays private**
- Your food logs, goals and API key are stored **only on your phone**, inside the app. There is no server and no account.
- The app's code is hosted for free on GitHub Pages. The code contains **no personal data**.
- The only thing that leaves your phone is the text you type into the chat box, which goes to Google so the AI can read it. Note: on Gemini's **free tier, Google may use what you send to improve its products**. Don't type anything you wouldn't want Google to see. Food descriptions are fine.

Setup takes about 15 minutes. You need a computer for Part 2. Everything else can be done on your phone.

---

## Part 1 — Get a free Gemini API key (3 min)

1. Go to **https://aistudio.google.com** and sign in with any Google account.
2. Click **Get API key** (left menu, or in the top-right corner).
3. Click **Create API key**. If it asks for a project, choose the default one or create one called "Nutri".
4. Copy the key. It is a long string that starts with `AIza…`.
5. Save it somewhere safe, such as your password manager or Notes. You'll paste it into the app in Part 4.

> Treat this key like a password. **Never** put it in any file you upload to GitHub. The app asks for it inside the app instead, and keeps it only on your phone.
> You won't be charged: as long as you never add billing to that Google project, it stays on the free tier. If you use it too much, it stops working for a few minutes. It never sends you a bill.

---

## Part 2 — Put the app online with GitHub Pages (7 min, on a computer)

1. Unzip `nutri-app.zip` on your computer. You'll get a folder called `nutri` that contains `index.html`, `app.js`, `styles.css`, `sw.js`, `manifest.webmanifest` and an `icons` folder.
2. Go to **https://github.com** and create a free account, or sign in. Your username will be part of the app's web address.
3. Click the **+** in the top-right corner, then **New repository**.
   - **Repository name:** something like `nutri` (any name works).
   - **Visibility:** choose **Public**. Free GitHub Pages requires a public repository. Only the app's code is public. Your data never goes here.
   - Leave everything else as it is and click **Create repository**.
4. On the new empty repository page, click the link **"uploading an existing file"**.
5. Open the unzipped `nutri` folder. Select **everything inside it**, including the `icons` folder, and drag it all into the browser window.
   - Use Chrome or Edge, because they upload folders correctly.
   - After uploading, check the file list. It must show `icons/` with 5 files inside it. If the `icons` folder is missing, drag that folder in separately.
   - Upload `SETUP-GUIDE.md` too if you like. It doesn't affect anything.
6. Scroll down and click **Commit changes**.
7. Open the repository's **Settings** tab, then click **Pages** in the left menu.
8. Under **Build and deployment**, set:
   - **Source:** *Deploy from a branch*
   - **Branch:** `main` and folder `/ (root)`, then click **Save**.
9. Wait 1–2 minutes and refresh the page. At the top you'll see **"Your site is live at https://YOUR-USERNAME.github.io/nutri/"**.
10. Open that link on your computer to check that the app loads.

> The web address isn't listed anywhere, and the page tells search engines not to index it. Even if someone found the link, they would only see an empty app. Your data and key are on your phone, not on the website.

---

## Part 3 — Install it on your phone (2 min)

### iPhone (use Safari)
1. Open **Safari** and go to `https://YOUR-USERNAME.github.io/nutri/`.
2. Tap the **Share** button (the square with an arrow pointing up).
3. Scroll down and tap **Add to Home Screen**. If you see an **Open as Web App** toggle, leave it **on**.
4. Tap **Add**. The Nutri icon now appears on your home screen.
5. **Always open Nutri from this icon.** The installed app keeps its own storage, separate from Safari's.

### Android (use Chrome)
1. Open **Chrome** and go to `https://YOUR-USERNAME.github.io/nutri/`.
2. Tap the **⋮** menu, then **Add to home screen** (or **Install app**), then **Install**.
3. Open Nutri from the new icon on your home screen or in your app drawer.

The app opens full-screen like a normal app and still opens when you have no internet. The AI chat needs internet.

---

## Part 4 — First-time setup inside the app (3 min)

1. Open Nutri from its home-screen icon and tap **Settings**.
2. Under **AI assistant**, paste your Gemini key into **Gemini API key**. Leave **Model** set to `gemini-flash-latest`.
3. Tap **Test connection**. You should see a ✓ and an estimate for a test banana.
   - If it fails, re-copy the key and make sure there are no spaces in it.
4. Set up your goals:
   - **Option A:** Fill in the **Goal calculator** (sex, age, height, weight, activity, goal), then tap **Apply to my goals**.
   - **Option B:** Type your own numbers under **Daily goals**.
5. Optional: fill in **Notes for the AI** with your usual portions, for example: *"My coffee has 30 ml of 2% milk. A bowl of rice means 200 g cooked. I live in Serbia."* This improves the estimates.
6. Pick a theme (Auto / Light / Dark / Black) and an accent color.

---

## Using it

- **Log food:** On the **Today** tab, type what you ate, for example *"2 scrambled eggs, a slice of toast with butter and a latte"*, then tap send. The AI splits it into items and adds them to the right meal.
- **Fix mistakes by chatting:** for example *"actually it was 3 eggs"*, *"remove the latte"* or *"move the toast to lunch"*. The AI updates the existing entries instead of adding new ones.
- **Ask questions:** for example *"how much protein do I have left?"* or *"what's a good dinner for my remaining calories?"*
- **Undo** appears after every AI change. Tap any entry to edit its numbers by hand or delete it.
- **Quick add** chips let you re-log your recent foods with one tap, without using the AI.
- **Water:** tap **+** or **−** to log glasses. You can change the glass size in Settings.
- **Other days:** use the **‹ ›** arrows to log yesterday. Tap the date to jump back to today.
- **History:** shows charts and averages for the last 7, 30 or 90 days. Tap a day to open it.
- **Review before adding** (in Settings) shows you the AI's items first, so you can approve them before they're saved.

**For more accurate numbers:** give amounts (grams, cups, "large", "half"), and mention brands or restaurants. AI estimates are approximations, usually within about 10–20% for typical foods.

---

## Back up your data (important)

Your data exists only on your phone. **Deleting the app from your home screen, or clearing website data, erases it.**
- About once a week, go to **Settings → Back up (JSON)** and save the file, for example to Files, iCloud Drive or Google Drive.
- To restore, or to move to a new phone: install the app, then go to **Settings → Restore backup** and choose that file. Then paste your API key again, because backups don't include it.
- **Export CSV** gives you a spreadsheet of everything you've logged.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "Free-tier limit reached" | Wait a minute and try again. Daily limits reset overnight. |
| "API key isn't valid" | Copy the key again from aistudio.google.com and paste it into Settings. |
| AI keeps failing on one model | In Settings, tap **Load list** next to Model and pick another *flash* model. |
| No "Install"/"Add to Home Screen" option | iPhone: you must use Safari. Android: you must use Chrome. The address must start with `https://`. |
| Site shows 404 | Wait 2 minutes after turning on Pages. Check that `index.html` is in the repository's main folder, not in a subfolder. |
| Icons missing | Check that the `icons` folder was uploaded with all 5 files. |

## Updating the app later
If you change any file, upload the new version to the same GitHub repository (**Add file → Upload files**, then **Commit**). Also open `sw.js` and raise the version number, for example `nutri-v1.0.0` → `nutri-v1.0.1`. Then fully close Nutri on your phone and open it again. Your data is not affected.
