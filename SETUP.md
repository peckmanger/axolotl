# Setting up Axolotl on your Mac

Follow the steps in order. Each step says **where** to click or what to type, **what you
should see**, and what to do if something else happens.

- **Terminal**: open it with ⌘ Space, type `Terminal`, press Return. Paste each command
  shown in a grey box, then press Return. Wait for the prompt (the line ending in `%`)
  to come back before running the next one.
- Wherever you see `YOURNAME` or `abcdefghijklmnopqrst`, replace it with your own value.
- Supabase and GitHub sometimes rename buttons slightly. If a label differs a little,
  look for the closest match in the same place.

Time needed: about 45 minutes.

| Part | What | Needed for |
|---|---|---|
| 1 | Install Git and Node | everything |
| 2 | Put the code on your Mac and test it | everything |
| 3 | Upload the code to GitHub | backup, and hosting later |
| 4 | Create the Supabase project | real accounts and sync |
| 5 | Load the database and the recovery-code function into Supabase | real accounts and sync |
| 6 | Add your Supabase address and key, and sign in for real | using the app on the Mac |
| 7 | Install a local copy as an app (optional, skip it) | testing only |
| 8 | Put it online with GitHub Pages, install on Mac and iPhone | everyday use |

---

## Part 1 · Install Git and Node (once)

### 1.1 Git

```bash
git --version
```

- **You see** `git version 2.x.x` → done, go to 1.2.
- **A window pops up** saying the `git` command requires the command line developer tools →
  click **Install**, accept the licence, wait for "The software was installed" (5–15 min),
  then run `git --version` again.

### 1.2 Node.js

1. Go to **https://nodejs.org** and click the big **LTS** download button (macOS installer, `.pkg`).
2. Open the downloaded file in Downloads and click through the installer (Continue → Agree → Install, enter your Mac password).
3. **Quit Terminal completely** (⌘ Q) and open it again, so it notices Node.
4. Check:

```bash
node --version
```

**You see** `v22.…` or higher. (`v20` is too old; install the current LTS.)

### 1.3 Chrome

The Mac side of Axolotl needs **Google Chrome** (or Microsoft Edge). Safari can't give web apps
access to a folder. Install Chrome from https://google.com/chrome if you don't have it.

---

## Part 2 · Put the code on your Mac

### 2.1 Download the bundle

In the project, download **`axolotl-app.bundle`** (the newest one attached in the thread).
It should land in your **Downloads** folder as `axolotl-app.bundle`. This one file contains the
code and its whole history.

### 2.2 Unpack it into a folder

```bash
cd ~
git clone ~/Downloads/axolotl-app.bundle axolotl
```

**You see** `Cloning into 'axolotl'...` and the prompt again. A folder `axolotl` now exists in
your home folder (Finder → Go → Home).

- `fatal: destination path 'axolotl' already exists` → you've done this before. Remove the old
  copy with `rm -rf ~/axolotl` and run the clone again.
- `warning: remote HEAD refers to nonexistent ref` → you have an old bundle. Download the newest
  one, `rm -rf ~/axolotl`, and clone again.

### 2.3 Install the libraries

```bash
cd ~/axolotl
npm install
```

Takes 1–3 minutes. **You see** at the end `added … packages` and possibly
`4 moderate severity vulnerabilities`. **Ignore the vulnerability message** and don't run
`npm audit fix`: the warnings are about development tools, not the app.

### 2.4 Run the tests

```bash
npm test
```

**You see** near the end:

```
 Test Files  10 passed (10)
      Tests  105 passed (105)
```

### 2.5 Try the demo (optional)

```bash
npm run dev:demo
```

**You see** `Local: http://localhost:5173/`. Open that address in Chrome. An orange bar says
*Demo mode · nothing leaves this browser*. You can create an account, scan the QR code with
your phone's authenticator app and click around. When you're done, go back to Terminal and
press **Control + C** to stop it.

---

## Part 3 · Upload the code to GitHub

### 3.1 Create an empty repository

1. Go to **https://github.com/new** (signed in).
2. **Repository name**: `axolotl`
3. **Public**. GitHub Pages hosting (Part 8) is free only for public repos. There are no secrets in the code.
4. Leave **Add a README file** unticked, **.gitignore** = None, **license** = None.
   The repository must be completely empty.
5. Click **Create repository**.

**You see** a page titled "Quick setup" with an address like
`https://github.com/YOURNAME/axolotl.git`.

### 3.2 Make a GitHub token (your "password" for Terminal)

GitHub doesn't accept your normal account password in Terminal. You make a **token** once and
paste it where Terminal asks for a password.

1. Open **https://github.com/settings/tokens/new**.
   (To click there instead: your profile picture, top right → **Settings** → at the very bottom of the
   left sidebar **Developer settings** → **Personal access tokens** → **Tokens (classic)** →
   **Generate new token** → **Generate new token (classic)**.)
2. If GitHub asks you to confirm your password or 2FA, do so.
3. **Note**: `axolotl mac`
4. **Expiration**: choose 90 days, or *No expiration*.
5. **Select scopes**: tick **repo** (the top-level box; its sub-boxes tick themselves) and **workflow**.
6. Scroll to the bottom → **Generate token**.
7. **Copy the token now** (starts with `ghp_`). It is shown only once. If you lose it, just make a new one.

### 3.3 Push

```bash
cd ~/axolotl
git remote set-url origin https://github.com/YOURNAME/axolotl.git
git push -u origin main
```

Terminal asks:

| Prompt | Type |
|---|---|
| `Username for 'https://github.com':` | your GitHub **username** (not your email), then Return |
| `Password for 'https://YOURNAME@github.com':` | **paste the token** (⌘ V), then Return. Nothing appears while you paste; that's normal. |

**You see** lines like `Writing objects: 100%` and finally
`branch 'main' set up to track 'origin/main'.` Refresh the repository page on GitHub and the
files are there. The Mac stores the token in your Keychain, so it won't ask again.

| If you see | Do |
|---|---|
| `Password authentication is not supported` / `Authentication failed` | You typed your account password, or pasted the token incompletely. Run `git push -u origin main` again and paste the token. |
| `Repository not found` | The address in `set-url` has a typo (check `YOURNAME` and the repo name), or the token has no **repo** scope. |
| `refusing to allow a Personal Access Token to create or update workflow` | The token is missing the **workflow** scope. Make a new token with it. |
| `src refspec main does not match any` | You have an old bundle. Redo Part 2 with the newest one. |
| `Updates were rejected` | The GitHub repo isn't empty (it got a README). Delete it (Settings → bottom → Delete this repository) and redo 3.1 with nothing ticked. |

From now on, to upload changes: `git add -A && git commit -m "what changed" && git push`.

---

## Part 4 · Create the Supabase project

### 4.1 New project

1. Go to **https://supabase.com/dashboard** and sign in (or sign up). **Remember which email you
   use here**, because it matters in 6.3.
2. Click **New project**.
3. **Name**: `axolotl`
4. **Database Password**: click **Generate a password**, then **copy it into your password manager**.
   You'll rarely need it, but it can't be shown again.
5. **Region**: **Central EU (Frankfurt)**
6. Click **Create new project**. Wait until the status changes from "Setting up project" (about 2 minutes).

### 4.2 Sign-in settings

All of these are in the left sidebar under **Authentication** (the person icon), in the
**Configuration** section.

| Page | Setting | Value |
|---|---|---|
| **Sign In / Providers** | *Allow new users to sign up* | On |
| | *Confirm email* | On |
| | Click **Email** in the provider list → *Minimum password length* | `12` → **Save** |
| **Multi-Factor** | *TOTP (App Authenticator)* | **Enabled** (it usually already is) → **Save** |
| **URL Configuration** | *Site URL* | `http://localhost:5173` → **Save** |
| | *Redirect URLs* → **Add URL** | `http://localhost:5173/**` and then `http://localhost:4173/**` |

The Site URL is where the link in the confirmation email takes you, so it must be where the app runs.

### 4.3 Write down three values

| Value | Where in Supabase | Looks like |
|---|---|---|
| **Project ID** ("project ref") | **Project Settings** (gear icon, bottom left) → **General** → *Project ID* | 20 lowercase letters, e.g. `abcdefghijklmnopqrst` |
| **Project URL** | Simplest: write it yourself as `https://` + your Project ID + `.supabase.co`. (It's also under **Project Settings** → **Data API**.) | `https://abcdefghijklmnopqrst.supabase.co`, **with nothing after `.co`**. If a page shows `…supabase.co/rest/v1/`, leave off the `/rest/v1/`. |
| **Publishable key** | **Project Settings** → **API Keys** → *Publishable key* (`sb_publishable_…`). If you only see the *Legacy* tab, use the **anon public** key there (`eyJ…`). | |

**Never copy the *secret* / *service_role* key into any file.** It bypasses all the database
rules. It is only used in the optional test in Part 9, typed straight into Terminal.

---

## Part 5 · Load the database and the recovery-code function into Supabase

Two things get uploaded: the **database** (tables plus the security rules) and a small
**edge function** that lets a recovery code remove a lost phone's authenticator.

### 5.1 Database (in the browser)

1. In Finder, open `axolotl` → `supabase` → `migrations` and open
   `20261129000000_init.sql` with **TextEdit** (right-click → Open With → TextEdit).
2. Select all (⌘ A) and copy (⌘ C).
3. In Supabase, left sidebar → **SQL Editor** → **+** (New query, or *Create a new snippet*).
4. Paste (⌘ V) and click **Run** (bottom right, or ⌘ Return).
5. If a dialog warns that the query has potentially destructive operations, click
   **Run this query**. The script changes permissions (`revoke`), which triggers that warning. That's expected.

**You see** `Success. No rows returned`.

**Check:** left sidebar → **Table Editor**. You should see these 8 tables:
`calendar_events`, `mfa_recovery_codes`, `profiles`, `projects`, `protocol_versions`,
`run_entries`, `runs`, `tasks`. None should carry a red *RLS disabled* / *Unrestricted* label.

| If you see | Do |
|---|---|
| `relation "profiles" already exists` | It has already been run once. Nothing to do. Run it only once. |
| any other error | Copy the full message into the thread. |

### 5.2 Recovery-code function (in Terminal)

**Log in:**

```bash
cd ~/axolotl
npx supabase@latest login
```

- The first time it asks `Need to install the following packages: supabase@… Ok to proceed? (y)` → type `y`, Return.
- A browser tab opens and asks you to authorise the Supabase CLI → click **Authorize**.
- If the browser shows a **verification code** and Terminal asks `Enter your verification code`,
  type the code into Terminal and press Return.
- **You see** `You are now logged in. Happy coding!`

If no browser opens: in Supabase click your avatar (top right) → **Account preferences** →
**Access Tokens** → **Generate new token**, copy it, and run
`npx supabase@latest login --token PASTE_TOKEN_HERE`.

**Deploy** (replace the 20 letters with your Project ID from 4.3):

```bash
npx supabase@latest functions deploy redeem-recovery-code --remote=abcdefghijklmnopqrst --use-api
```

**You see** a line saying `redeem-recovery-code` was deployed to your project.

**Check:** Supabase left sidebar → **Edge Functions** lists `redeem-recovery-code`.

| If you see | Do |
|---|---|
| `Cannot connect to the Docker daemon` | You left out `--use-api`. Run the command again with it. |
| `Unauthorized` / `Access token not provided` | Run the login step again. |
| `Project not found` | The Project ID is wrong. It's the 20 letters, not the full URL. |

---

## Part 6 · Add your Supabase address and key, and sign in for real

### 6.1 Create your settings file

```bash
cd ~/axolotl
cp .env.example .env.local
open -e .env.local
```

TextEdit opens the file. Change the three lines so they read (with your values from 4.3):

```
VITE_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...your key...
VITE_DEMO=0
```

- No spaces around `=`, no quotes.
- The URL ends in `.supabase.co`. Nothing after it: no `/rest/v1/`, no `/`.
- The key goes in `VITE_SUPABASE_ANON_KEY` even if it's called "publishable" in Supabase.

Save (⌘ S) and close. `.env.local` is in `.gitignore`, so git never uploads it.
(Files starting with a dot are hidden in Finder. ⌘ Shift . shows them.)

### 6.2 Start the app

```bash
npm run dev
```

Open **http://localhost:5173** in Chrome. **You see** the Axolotl sign-in page **without** the
orange demo bar.

If you see a page titled **Connect Supabase** instead, it lists what's wrong in `.env.local`
(or says the values are empty if the file wasn't found). Fix the file, press Control + C, and run
`npm run dev` again. Changes in `.env.local` are only read when `npm run dev` starts.

### 6.3 Create your account

1. Click **Create account**. Enter your email and a password of 12+ characters with a number.
2. **You see** "Account created. Open the confirmation link we emailed you, then sign in."
3. Open the email from Supabase and click **Confirm your mail**. It opens the app.

   **No email?** Supabase's built-in mail service only sends to the email address of your
   **Supabase account itself** (the one from 4.1), and only a few per hour. Use that same email
   for Axolotl. Also check spam.
4. Sign in with your email and password.
5. **Set up two-factor sign-in**: open your authenticator app (the iPhone **Passwords** app → + → *Set Up Verification Code*,
   or 1Password / Google Authenticator), scan the QR
   code, type the 6-digit code, click **Verify and turn on**.
6. **Save these codes**: click **Download .txt**, store the file in your password manager or print it,
   tick *I have saved my recovery codes*, click **Continue**.

### 6.4 Connect your lab folder

1. In the black bar at the top, click **Choose folder**.
2. Make or pick a folder in **iCloud Drive**, e.g. `iCloud Drive/Axolotl`, and click **Select**.
3. Chrome asks whether the site may view and then edit the files in that folder → allow both
   (**View files**, then **Edit files** / **Save changes**).
4. Click **Storage & security** in the sidebar. **You see** *Folder: Connected · Axolotl* and,
   at the bottom left, *Synced just now*.

---

## Part 7 · Install Axolotl as an app on the Mac

The development server (`npm run dev`) is for testing. For daily use, build the real app and
install it from Chrome.

```bash
cd ~/axolotl
npm run build
npm run preview
```

**You see** `Local: http://localhost:4173/`. Open it in Chrome, then click the **install icon** at the right
end of the address bar (a monitor with a down-arrow), or the ⋮ menu → **Cast, save and share** →
**Install page as app…** → **Install**.

Axolotl opens in its own window and appears in Launchpad and the Dock (right-click → Options →
Keep in Dock). After restarting Chrome, the app may show an orange bar asking to **Allow access**
to your folder again. That is Chrome's rule; click it.

Note: this installed copy only works while `npm run preview` runs in Terminal. **You can skip
this part** and go straight to Part 8, which installs the online version instead.

---

## Part 8 · Put Axolotl online with GitHub Pages (Mac app and iPhone)

Once this is done, Axolotl lives at **`https://YOURNAME.github.io/axolotl/`** (your GitHub
username in lower case). You install it from there on the Mac **and** the iPhone, and Terminal
no longer needs to run. Every `git push` updates it automatically within about two minutes.
There is no badge or banner from GitHub.

The code already contains everything Pages needs: a workflow file
(`.github/workflows/deploy.yml`) that tests, builds and publishes the app on every push.

### 8.1 Make the repository public

GitHub Pages is free for **public** repositories. (Private needs a paid GitHub plan.) The code has
no secrets, and your lab data never goes into the repo.

On GitHub, open your `axolotl` repository → **Settings** (tab at the top) → **General** → scroll to the
bottom, **Danger Zone** → **Change repository visibility** → **Change to public** → confirm.
Skip this if it's already public.

### 8.2 Give GitHub your Supabase address and key

Repository → **Settings** → left sidebar **Secrets and variables** → **Actions**.

1. **Variables** tab → **New repository variable**
   - Name: `VITE_SUPABASE_URL`
   - Value: `https://abcdefghijklmnopqrst.supabase.co` (same as in `.env.local`)
   - **Add variable**
2. **Secrets** tab → **New repository secret**
   - Name: `VITE_SUPABASE_ANON_KEY`
   - Secret: your publishable key (same as in `.env.local`), pasted with no quotes or spaces
   - **Add secret**

Names must be exactly as written, in capitals. Never add the secret / service_role key here.

### 8.3 Switch Pages on

Repository → **Settings** → left sidebar **Pages** → *Build and deployment* → **Source**: choose
**GitHub Actions**. (There's nothing to save; the choice applies at once.)

### 8.4 Push the code

```bash
cd ~/axolotl
git pull ~/Downloads/axolotl-app.bundle main
git push
```

(Use the newest `axolotl-app.bundle` from the thread.) Then open the repository's **Actions** tab.
**You see** a run called *Deploy to GitHub Pages* with a yellow dot, turning into a green ✓ after
about 2 minutes. Click it: the **deploy** box shows your address.

| If you see | Do |
|---|---|
| `git push` says `refusing to allow a Personal Access Token to create or update workflow` | Your token lacks the **workflow** scope. Make a new one (3.2, tick **repo** and **workflow**). Then remove the stored old one: open the **Keychain Access** app, search `github.com`, delete the entry, and `git push` again (paste the new token). |
| Red ✗, log says *Add the VITE_SUPABASE_URL variable…* | 8.2 is missing or misspelt. Fix it, then Actions → *Deploy to GitHub Pages* → **Run workflow** → **Run workflow**. |
| Red ✗ in the **deploy** step, mentions Pages not enabled / `Get Pages site failed` | Do 8.3, then **Run workflow** again. |
| Red ✗ in `npm test` | Send me the log (click the failed step, copy the text). |
| Address shows GitHub's 404 page | Wait a minute after the green ✓, then reload. Check the address ends in `/axolotl/`. |

### 8.5 Tell Supabase the new address

Supabase → **Authentication** → **URL Configuration**:

1. **Site URL**: `https://YOURNAME.github.io/axolotl/` → **Save**.
2. **Redirect URLs** → **Add URL** → `https://YOURNAME.github.io/axolotl/**` → **Save**.
3. Delete any `netlify.app` entries (the bin icon next to them).

### 8.6 Install on the Mac

1. If you installed Axolotl earlier (from localhost or Netlify): open it, click ⋮ at the top right of its
   window → **Uninstall Axolotl** → **Remove**.
2. Open `https://YOURNAME.github.io/axolotl/` in **Chrome** and sign in (password + authenticator
   code). Each address counts as a separate site, so you sign in once more.
3. Click **Choose folder** and pick the **same** iCloud folder. Axolotl recognises it.
4. Install: the install icon at the right end of the address bar, or ⋮ → **Cast, save and share** →
   **Install page as app…** → **Install**.

### 8.7 Install on the iPhone

1. Open `https://YOURNAME.github.io/axolotl/` in **Safari**.
2. **Share** (square with arrow) → scroll → **Add to Home Screen** → **Add**.
3. Open Axolotl from the Home Screen and sign in.

### After an update

When a new version is pushed, the app downloads it in the background and shows a black bar
**A new version of Axolotl is ready** with a **Reload** button. (Versions from before Phase 2
step 1 don't have that bar yet: close **all** Axolotl windows once and open it again.)
On the iPhone: swipe Axolotl away in the app switcher and open it again.

## Part 9 · Optional: test sign-in against your real Supabase

This creates a throwaway user, enrols two-factor with a generated code, checks that the database
refuses access until two-factor is done, then deletes the user. It's safe to run while your project
holds no lab data. It needs the **secret / service_role** key (Project Settings → API Keys →
*Secret keys* → reveal, or Legacy → *service_role*), typed only into this one command:

```bash
cd ~/axolotl
LIVE_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co \
LIVE_SUPABASE_ANON_KEY=PUBLISHABLE_KEY \
LIVE_SUPABASE_SERVICE_ROLE_KEY=SECRET_KEY \
npm run test:live
```

**You see** `Tests  1 passed (1)`.

---

## Part 10 · Installing an update

Each new step arrives as a new `axolotl-app.bundle` in the thread.

1. In Finder → **Downloads**, delete any old `axolotl-app.bundle` (and `axolotl-app (1).bundle`
   and so on), so the new one keeps its exact name.
2. Download the new `axolotl-app.bundle` from the thread.
3. In Terminal:

   ```bash
   cd ~/axolotl
   git pull ~/Downloads/axolotl-app.bundle main
   npm install
   npm test
   git push
   ```

   **You see** after `git pull`: a list of changed files ending in `files changed`. After `npm test`:
   `Tests  … passed`. After `git push`: lines ending in `main -> main`.
4. If the update says it has a database change, run that SQL file now (same steps as 5.1, with the
   file name given in the thread). Each such file is safe to run twice.
5. GitHub → your repository → **Actions**: wait for the green ✓ (about 2 minutes).
6. Open Axolotl. Click **Reload** when the black bar appears, or close all its windows and reopen.

| If you see | Do |
|---|---|
| `Please commit your changes or stash them before you merge` | You changed a file by hand. Run `git stash`, then the `git pull` line again. |
| `fatal: Need to specify how to reconcile divergent branches` | Run `git config pull.rebase false` once, then the `git pull` line again. |
| `does not appear to be a git repository` / `No such file` | The bundle is not in Downloads under exactly `axolotl-app.bundle`. Redo steps 1–2. |
| `npm test` shows failures | Don't push. Copy the output into the thread. |

## Part 11 · Who can have an account

The live app has no **Create account** button. To make sure nobody can sign up through Supabase
directly either, switch sign-ups off there:

1. supabase.com → your project → left sidebar **Authentication**.
2. Under *Configuration*, click **Sign In / Providers**.
3. In **User Signups**, turn **Allow new users to sign up** off → **Save changes**.

**Check for strangers:** Authentication → **Users**. Every row should be you. To remove someone,
click **…** at the end of their row → **Delete user** → confirm. Their rows in every Axolotl table
are deleted with them.

**Adding a labmate later:** Authentication → **Users** → **Add user** → **Create new user** → enter
their email and a temporary password, tick **Auto Confirm User** → **Create user**. Give them the
password; on first sign-in the app asks them to set up their authenticator. They only ever see
their own data.

## Quick fixes

| You see | Do |
|---|---|
| `command not found: npm` | Node isn't installed or Terminal wasn't restarted. Redo 1.2. |
| `Connect Supabase` page | It lists what's wrong in `.env.local`. See 6.1–6.2. |
| "Invalid path specified in request URL" on Create account / Sign in | `VITE_SUPABASE_URL` has something after `.supabase.co` (often `/rest/v1/`). Make it exactly `https://<project id>.supabase.co`, save, Control + C, `npm run dev`. (Newer versions of the app remove the extra part themselves.) |
| "Failed to fetch" / "No connection" on Create account | The Project URL has a typo, or the project is paused. Check the 20 letters, and the project's status in the dashboard. |
| "Confirm your email first" | Click the link in the email. See 6.3 if none arrives. |
| Confirmation link opens a page that doesn't load | Start the app (`npm run dev`) first. Site URL must be `http://localhost:5173` (4.2). |
| "That code is not right" | iPhone Settings → General → Date & Time → *Set Automatically* on. Then use the next code. |
| Lost your phone | Sign in with your password → *Lost your phone? Use a recovery code* → set up a new authenticator. |
| "Invalid API key" on the online app | The GitHub secret `VITE_SUPABASE_ANON_KEY` is wrong. Settings → Secrets and variables → Actions → Secrets → the pencil icon → paste again → **Update secret**. Then Actions → **Run workflow**, and close every Axolotl window before reopening. |
| Supabase project paused | Free projects pause after 7 days unused. Dashboard → **Restore project**. Nothing is lost. |

---

## Part 12 · Keeping the database awake

Supabase puts a **Free Plan** project to sleep when it sees too little
database activity over a week. Their own wording: *"Typically a few user
requests to the database each day over the previous week is enough to keep
the project from being paused."* Axolotl gets used in bursts, so a quiet
fortnight is perfectly normal — and would otherwise pause the database and
leave the app unable to sync until you woke it up by hand.

So the repository now runs a tiny scheduled job. Four mornings a week
(Monday, Wednesday, Friday and Sunday) GitHub calls one function on your
database, `public.ping()`, which returns the server's clock and reads nothing
at all. That is a real query, which is what Supabase counts.

**There is nothing to set up.** It uses the same `VITE_SUPABASE_URL` variable
and `VITE_SUPABASE_ANON_KEY` secret you added in Part 8.2. Merging the branch
and running the migration is all it needs.

### Checking it is working

1. Go to your repository on github.com and click the **Actions** tab.
2. In the list on the left, click **Keep Supabase awake**.
3. You should see a run every couple of days with a green ✓. Click one and
   open the step to see the time your database answered with.
4. To test it now, click **Run workflow** → **Run workflow**. It takes a few
   seconds.

### Two things worth knowing

- **GitHub switches scheduled jobs off in a repository nobody has touched for
  60 days**, and emails you when it does. If that happens, open the Actions
  tab, click **Keep Supabase awake**, and press **Enable workflow**.
- **This is a nudge, not a guarantee.** Supabase does not publish the exact
  threshold and says a few requests a day is *usually* enough. They email the
  project owner about a week before a pause and again once it happens, so
  read anything from Supabase rather than binning it. If a project ever does
  pause, nothing is lost: open supabase.com/dashboard, click the project and
  press **Resume project**, and it comes back with its data and settings.

If Axolotl ever becomes something you cannot have down for an afternoon, the
Pro plan ($25/month) is never paused — but for one person's lab book, the
scheduled ping plus reading Supabase's warning emails is the sensible answer.

---

## Part 13 · Security settings only you can switch on

The app itself was hardened on 30 Nov 2026 (see *What the app now does* at
the end). These are the settings that live in your accounts and on your
Mac, so only you can change them. Each takes a minute or two. Steps marked
**SQL** need the Supabase SQL Editor; nothing else does.

### 13.1 Merge the update and run its migration (**SQL**)

1. Open the pull request <https://github.com/peckmanger/axolotl/pull/9>.
2. Wait for the checks to go green, click **Merge pull request** →
   **Confirm merge**.
3. Open <https://supabase.com/dashboard>, click your project, then **SQL
   Editor** in the left sidebar → **+ New query**.
4. On github.com, open
   `supabase/migrations/20261130090000_least_privilege.sql`, click the
   **Copy raw file** icon (two overlapping squares, top right of the file),
   paste it into the Supabase query, and click **Run**. It should say
   *Success. No rows returned*. Running it twice does no harm.
5. In the Axolotl app, click **Reload** when the "new version" bar appears
   (or close every Axolotl window and open it again).

### 13.2 GitHub: secret scanning, push protection, Dependabot, code scanning

1. Open <https://github.com/peckmanger/axolotl> → **Settings** (the gear tab
   at the top right of the repository) → in the left sidebar, **Advanced
   Security** (older layouts call it **Code security and analysis**).
2. Click **Enable** (or switch on) for each of these, in this order:
   - **Dependency graph** (usually already on for a public repository)
   - **Dependabot alerts**
   - **Dependabot security updates**
   - **Grouped security updates**
   - **Secret Protection** / **Secret scanning** (on by default for public
     repositories; leave it on)
   - **Push protection** (under secret scanning): this blocks a push that
     contains a secret key before it reaches GitHub
3. Under **Code scanning**, next to **CodeQL analysis**, click **Set up** →
   **Default** → **Enable CodeQL**. It runs on every pull request and once a
   week; results appear under the **Security** tab.
4. **Dependabot version updates** need nothing: the repository now has a
   `.github/dependabot.yml`, so every Monday Dependabot opens at most one
   grouped pull request with updates. Read the list, wait for the green
   checks, then merge it like any other pull request.

### 13.3 GitHub: protect the account that can deploy

Anyone who can push to `main` can change the app that holds your folder
permission, so the GitHub account is worth protecting.

1. Click your avatar (top right) → **Settings** → **Password and
   authentication**.
2. Under **Two-factor authentication**, if it says *Not enabled*, click
   **Enable two-factor authentication** and follow the steps with your
   authenticator app. Save the recovery codes somewhere offline.
3. Back in the repository: **Settings** → **Actions** → **General**. Under
   **Fork pull request workflows from outside collaborators**, choose
   **Require approval for all outside collaborators**. Under **Workflow
   permissions**, choose **Read repository contents and packages
   permissions**, then click **Save** under each section you changed.

### 13.4 Supabase: Security Advisor and your own account

1. In the Supabase dashboard, click your project → **Advisors** in the left
   sidebar → **Security Advisor** → **Rerun linter** (or **Refresh**).
2. Expected result after 13.1: no errors. A warning about **Leaked password
   protection** is a paid-plan feature and can be ignored. If anything else
   shows up, copy its title into the project chat.
3. Protect the Supabase account itself: click your avatar (bottom left or
   top right) → **Account preferences** → **Security** → **Multi-factor
   authentication** → **Add new app** and scan the code.
4. Check **Authentication** → **Sign In / Providers** → **Allow new users to
   sign up** is **off** (Part 11).
5. Never paste the **secret** (`sb_secret_…`) or **service_role** key
   anywhere: not in GitHub, not in `.env.local`. The app refuses to start
   with one. If you ever did, go to **Project Settings** → **API Keys** and
   create a new secret key / roll the JWT secret, then tell me.

### 13.5 The Mac

1. **FileVault (disk encryption):** Apple menu  → **System Settings** →
   **Privacy & Security** → scroll down to **FileVault** → **Turn On…**.
   Choose to store the recovery key in your iCloud account or write it down.
2. **Lock the screen:** System Settings → **Lock Screen** → **Require
   password after screen saver begins or display is turned off** →
   **Immediately**.
3. **Updates:** System Settings → **General** → **Software Update** →
   the **(i)** next to *Automatic updates* → switch everything on. Chrome
   updates itself; ⋮ → **Help** → **About Google Chrome** shows if one is
   waiting.

### 13.6 A Chrome profile just for Axolotl

A separate profile has no extensions, so no extension can read the app's
pages or use its folder permission.

1. In Chrome, click your profile picture (top right) → **Add Chrome
   profile** (or **Add**) → **Continue without an account** → name it
   **Axolotl** → **Done**. A new window opens.
2. In that window, go to <https://peckmanger.github.io/axolotl/>, then
   ⋮ → **Cast, save and share** → **Install page as app…** → **Install**.
3. Open the new app, sign in, and choose your lab folder again (13.7).
4. In the old profile, uninstall the old Axolotl app: open it → ⋮ (top
   right of the app window) → **Uninstall Axolotl…**. Your data is safe in
   the folder and in Supabase.
5. Leave this profile without extensions: ⋮ → **Extensions** →
   **Manage Extensions** should show none.

### 13.7 The folder

1. Use one folder that holds nothing but the lab book, for example
   **iCloud Drive → Axolotl → Lab book**. Never choose Documents, Desktop,
   Downloads, your home folder or the top of iCloud Drive.
2. The app now only ever touches its own subfolders (`projects`,
   `experiments`, `protocols`, `calendar`, `todos`, `lab-book`) and the
   hidden `.labcompanion` folder, and only `.json` files.
3. To see what the app is allowed to do, or to revoke it: in the app window,
   click the **site info icon** left of the address (or ⋮ → **App info**) →
   **Site settings** → **File editing**.

### 13.8 Backups that are not iCloud

iCloud syncs mistakes too, so keep an independent copy.

1. Make sure the lab book is really on the Mac: System Settings → click
   **your name** at the top → **iCloud** → **Drive** (or **iCloud Drive**)
   → switch **Optimise Mac Storage** **off**.
2. Plug in an external disk → System Settings → **General** → **Time
   Machine** → **Add Backup Disk…** → choose it → **Set Up Disk**. Time
   Machine then keeps hourly versions of the folder.
3. If files are ever deleted in iCloud, <https://www.icloud.com/iclouddrive>
   → **Recently Deleted** keeps them for 30 days.
4. Inside the app, every file it overwrites or deletes is also kept (last
   10 versions) in the hidden `.labcompanion/history` folder. In Finder,
   press **⌘ ⇧ .** to show hidden folders.

### What the app now does

- **Folder:** only its own subfolders and `.json` files; names from
  Supabase or from files must be plain letters, digits, `-` and `_`, so a
  record can never point at another file; no file over 5 MB is read or
  written; the old version is kept before any overwrite or delete; and if
  more than 5 files would be deleted at once (asked by the server, or
  vanished from the folder), a bar asks you first.
- **Content Security Policy** in the page: only the app's own scripts run,
  and data can only go to this site and your Supabase project.
- **No framing:** the app refuses to run inside another page.
- **Service worker** caches only the app's own files, never Supabase data.
- **Database:** helper and trigger functions are no longer callable from
  the API, and any table added later stays closed until a migration opens it.
- **Deploy** stops if a shipped dependency has a known high-severity
  vulnerability.


---

## Part 14 · The protocol archive (one migration)

The update that adds the protocol archive, the new Settings and the
right-click menu needs one SQL migration. **Run it before you archive your
first protocol**, otherwise the archive cannot reach Supabase and shows up as
*Rejected* under Settings → Storage → Sync.

1. Merge the pull request on github.com (**Merge pull request** →
   **Confirm merge**) and wait for the deploy to finish (Actions tab, green tick).
2. Open <https://supabase.com/dashboard>, click your project, then **SQL
   Editor** in the left sidebar → **+ New query**.
3. On github.com, open
   `supabase/migrations/20261201120000_protocol_archive.sql`, click the
   **Copy raw file** icon (two overlapping squares, top right of the file),
   paste it into the Supabase query, and click **Run**. It should say
   *Success. No rows returned*. Running it twice does no harm.
4. In the Axolotl app, click **Reload** when the "new version" bar appears.

Nothing else changes in Supabase: calculations changed for an experiment live
in the experiment's existing settings, and the right-click menu and the new
Settings layout are app-only.

---

## Part 15 · Notifications that arrive when Axolotl is closed

Timers already ring while Axolotl is open. This part lets the server send
them, so a timer that ends while you are at the bench, or your morning
summary, arrives anyway.

It is four steps, all of them in a browser: make the keys in Axolotl, paste
them into Supabase, let GitHub put the push function on your project, and
start the scheduler. Twenty minutes, once. Nothing is installed on your
computer and nothing is typed into a Terminal; your Mac holds no part of
this, and the keys never touch it beyond the page you make them on.

Have two tabs open: Axolotl, and your Supabase project
(<https://supabase.com/dashboard>).

### 15.1 Make the keys (in Axolotl)

The keys are the proof that a notification came from your Axolotl and
nobody else's. Axolotl makes them in the page itself.

1. Axolotl → **Settings** → **Notifications**.
2. Under **Setting up the server**, click **Make the keys**.
3. Three boxes appear: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
   `VAPID_SUBJECT`. Type your own email address after `mailto:` in the last
   one.

Leave the page open; the next step pastes from it. The keys are not saved
anywhere, so if you navigate away before pasting them, just make a new pair.

### 15.2 Put the three secrets into Supabase

1. In the dashboard, click your project → **Edge Functions** in the left
   sidebar → the **Secrets** tab (older layouts: **Project Settings** →
   **Edge Functions** → **Add new secret**).
2. Click **Add new secret** and add these three, one at a time, using the
   **Copy** button beside each box in Axolotl. The name on the left, the
   value on the right:

   | Name | Value |
   | --- | --- |
   | `VAPID_PUBLIC_KEY` | the long value |
   | `VAPID_PRIVATE_KEY` | the shorter value |
   | `VAPID_SUBJECT` | `mailto:` and your email, e.g. `mailto:paul@example.org` |

   Paste each value with no spaces and no quotation marks.
3. Click **Save**. The private key now lives in Supabase and nowhere else.
   Anyone who has it can send notifications to your devices, so do not put
   it in GitHub, in a note, or in the project chat.

### 15.3 Let GitHub deploy the push function

GitHub already builds and publishes Axolotl for you; it can put the push
function on Supabase in the same way. It needs two things first, both from
the browser.

1. Make a Supabase access token:
   <https://supabase.com/dashboard/account/tokens> → **Generate new token**
   → name it `axolotl-github`. Give it as little as it needs:

   - **Resources**: this project only, not every project in the
     organisation.
   - **Permissions**: start from the **No access** preset, then set **Edge
     Functions** to **Read and write**. That is the permission "deploy a
     function" sits under, and nothing else is needed. The review step
     rating the token *Medium* risk is expected.
   - **Expiry**: whatever date you are happy with, up to a year. When it
     lapses the deploy workflow turns red and you make a new token; nothing
     else breaks.
   - Ignore **Create legacy token**, which is the old account-wide
     full-access kind.

   **Generate token** → copy it. It is shown once, and its permissions
   cannot be changed afterwards: to change them, delete the token, make
   another, and paste the new one into GitHub.
2. In the repository: **Settings** → **Secrets and variables** → **Actions**
   → **Secrets** tab → **New repository secret**, twice:

   | Name | Value |
   | --- | --- |
   | `SUPABASE_ACCESS_TOKEN` | the token you just copied |
   | `SUPABASE_PROJECT_REF` | the part of your project address before `.supabase.co` (Project Settings → Data API → Project URL), e.g. `abcdefghijklmnopqrst`. Pasting the whole address works too. |

   The secret / service_role key is **not** needed here, and must never go
   into GitHub.
3. **Actions** tab → **Deploy the server functions** in the left list → **Run
   workflow** → **Run workflow**. It takes about a minute and finishes with a
   green tick. Axolotl's own **Setting up the server** panel folds itself
   away once the function answers, which is how you know it took.

From now on it deploys itself whenever the function's code changes, so you
never do this step again.

The function is deployed with `--no-verify-jwt`, deliberately: the scheduler
is not a signed-in person, so the function checks who is calling for itself —
a shared secret for the scheduler, your own session for anything else.

### 15.4 Run the two migrations (**SQL**)

1. Dashboard → **SQL Editor** → **+ New query**.
2. On github.com open
   `supabase/migrations/20261201090000_notifications.sql`, click the **Copy
   raw file** icon (two overlapping squares, top right of the file), paste
   it into the query box, click **Run**. Expect *Success. No rows returned*.
3. **+ New query** again, and do the same with
   `supabase/migrations/20261201100000_cultures.sql` (that one is Part 15,
   the culture tracker; run it now while you are here).
4. **+ New query** once more. Paste this, with your own project address
   between the quotation marks, and click **Run**:

   ```sql
   select public.axolotl_push_setup('https://<project-ref>.supabase.co');
   ```

   It answers *Axolotl push is scheduled. Timers are checked every 10
   seconds, summaries every 15 minutes.* If it complains about the address,
   copy the **Project URL** from **Project Settings** → **Data API** and
   paste that exactly, with no slash at the end.

   This also makes a random secret that the scheduler shows the push
   function, so nobody else can set your notifications off. It is kept in
   Supabase's vault; you never see it or need it.

### 15.5 Turn them on, on each device

On **the Mac or the PC**, in Chrome or Edge:

1. Open Axolotl → **Settings** → **Notifications**.
2. Click **Turn on notifications**. The browser asks; click **Allow**.
3. Click **Send a test**. A notification should appear within a few seconds.
4. Tick what this device should get. A computer is usually timers and the
   morning summary; leave the culture reminders to the phone if you prefer.

On **the iPhone** there is one extra step, and it is the one everybody
misses: notifications only work for Axolotl **added to the Home Screen**.

1. Open <https://peckmanger.github.io/axolotl/> in **Safari** (not Chrome).
2. Tap the **Share** button (the square with the arrow) → scroll down →
   **Add to Home Screen** → **Add**.
3. Open Axolotl **from the new Home Screen icon**, sign in, then
   **Settings** → **Notifications** → **Turn on notifications** → **Allow**
   → **Send a test**.
4. Needs iOS 16.4 or later. If **Turn on notifications** is greyed out,
   you are in Safari rather than the Home Screen app.

### 15.6 If a test does not arrive

- **"The server is not set up for push yet"**: 15.2 or 15.3 has not taken.
  Check the three Supabase secrets are spelled exactly as above, then run
  **Deploy the server functions** again from the **Actions** tab.
- **The workflow went red**: open it and read the last step. *Nothing to do
  yet* means the two repository secrets from 15.3 are missing. *Invalid
  access token* or *Project not found* means one of them is wrong, or the
  token has expired; make the token again and paste both afresh. If it
  complains about permissions, make the token again with **Project
  settings** → **Read only** added: the CLI sometimes looks the project up
  before deploying.
- **"Notifications are blocked"**: the browser is refusing before Axolotl
  is asked. Mac: click the icon left of the address (or ⋯ → **App info**) →
  **Notifications** → **Allow**, and System Settings → **Notifications** →
  **Google Chrome**. Windows: the same menu, plus **Settings** → **System**
  → **Notifications**, and turn **Do not disturb** / **Focus assist** off.
  iPhone: **Settings** → **Notifications** → **Axolotl**.
- **The test works but a timer does not**: the timer has to be started
  while you are signed in and online, so the server knows about it. Check
  **Settings** → **Sync** says *Online*.
- **Nothing at all, on any device**: dashboard → **Edge Functions** →
  `push` → **Logs**, and **Integrations** → **Cron** → `axolotl-push-timers`
  for its last runs. Copy anything red into the project chat.

### What arrives, and what cannot

- **A timer ending** arrives within about ten seconds of the time it ends.
- **A morning summary** (to-dos due or overdue, cultures that need
  something) arrives once a day at the time you chose, and only when there
  is something to say.
- **An evening check** names any run still open, so nothing is left
  running overnight by mistake.
- **A counting-down timer on the lock screen** is not possible for a web
  app: iPhone Live Activities are for native apps only. What you get is the
  notification at zero, a number on the app icon, and the live countdown
  whenever Axolotl is open. If the lock-screen countdown ever matters more
  than everything else, that is the one feature that would justify
  wrapping Axolotl as a native app.

---

## Part 16 · Axolotl on Windows

Axolotl runs the same on a Windows PC as on a Mac: same app, same folder,
same account. Only the words around it change — File Explorer instead of
Finder, OneDrive instead of iCloud Drive, Ctrl instead of ⌘ — and the app
now says whichever is right for the computer you are on.

### 16.1 Install it

1. Open **Chrome** or **Edge** (both work; Firefox has no folder access).
2. Go to <https://peckmanger.github.io/axolotl/>.
3. Chrome: ⋮ (top right) → **Cast, save and share** → **Install page as
   app…** → **Install**.
   Edge: ⋯ (top right) → **Apps** → **Install this site as an app** →
   **Install**.
4. It appears in the Start menu. Right-click it → **Pin to taskbar** if you
   want it beside your other apps. Right-clicking the taskbar icon also
   lists Today, Calendar, Cultures and Calculators.

### 16.2 Choose the folder

1. In Axolotl: **Settings** → **Storage** → **Choose folder**.
2. Make a folder that holds nothing but the lab book, for example
   `OneDrive\Documents\Axolotl`, and pick that. Never pick Documents,
   Desktop, Downloads or the top of OneDrive.
3. Windows asks *Let site edit files?* → **Edit files**. Axolotl only ever
   touches its own subfolders and `.json` files inside them.
4. If you use OneDrive: in **File Explorer**, right-click the Axolotl
   folder → **Always keep on this device**. Otherwise OneDrive may leave
   files "online only", and Axolotl cannot read one of those while the PC
   is offline. It says so in Settings rather than treating the file as
   deleted.

### 16.3 What is different on Windows

- **Earlier versions** of a file are in the hidden `.labcompanion\history`
  folder. In File Explorer: **View** → **Show** → **Hidden items**.
- **Sync copies.** When two computers change the same entry at the same
  moment, OneDrive keeps both and names one `…-DESKTOP-1AB2C3D.json`.
  Axolotl never reads those, and lists them in **Settings** → **Storage**
  so you can copy anything you need across and delete the copy.
- **Keyboard:** the shortcuts in the note editor are **Ctrl+B**,
  **Ctrl+I**, **Ctrl+K** (⌘ on a Mac).
- **The phone stays an iPhone.** Nothing about Windows changes that half.

### 16.4 Using both a Mac and a PC

Point both at the same folder in the same cloud drive and they share one
lab book: whichever computer you are sitting at, Axolotl publishes to
Supabase and your phone sees it. Two computers can even edit at once — the
app keeps both versions rather than losing one, and tells you where the
other copy is.

---

## Part 17 · Culture care (one migration)

The update that plans culture care for the week, asks for a lab item number
when you freeze a line down, and sets a split reminder from a maximum count
needs one SQL migration. It only adds two columns, so it is safe to run
**before** you merge, and that is the best order: then nothing is ever
*Rejected* under Settings → Storage → Sync.

1. Open <https://supabase.com/dashboard>, click your project, then **SQL
   Editor** in the left sidebar → **+ New query**.
2. On github.com, open the pull request, then **Files changed**, find
   `supabase/migrations/20261202120000_culture_care.sql`, click **⋯** →
   **View file**, then the **Copy raw file** icon (two overlapping squares,
   top right). Paste it into the Supabase query and click **Run**. It should
   say *Success. No rows returned*. Running it twice does no harm.
3. Merge the pull request (**Merge pull request** → **Confirm merge**) and
   wait for the deploy to finish (Actions tab, green tick).
4. In the Axolotl app, click **Reload** when the "new version" bar appears.

Nothing else changes in Supabase. The week's care is worked out from each
line and its log, and the cultures linked to an experiment live in the
experiment's existing settings.

---

## Part 18 · Plasmids and primers (one migration)

The update that adds the plasmid and primer repository needs one SQL
migration. **Run it before you add your first plasmid**, otherwise the new
records cannot reach Supabase and show up as *Rejected* under Settings →
Storage → Sync. (They are safe on the Mac in the meantime, and go up once
the migration has run.)

1. Merge the pull request on github.com (**Merge pull request** →
   **Confirm merge**) and wait for the deploy to finish (Actions tab, green
   tick).
2. Open <https://supabase.com/dashboard>, click your project, then **SQL
   Editor** in the left sidebar → **+ New query**.
3. On github.com, open
   `supabase/migrations/20261202160000_plasmids.sql`, click the **Copy raw
   file** icon (two overlapping squares, top right of the file), paste it
   into the Supabase query, and click **Run**. It should say *Success. No
   rows returned*. Running it twice does no harm.
4. In the Axolotl app, click **Reload** when the "new version" bar appears.

### 17.1 What you get

**Plasmids & primers** is a new section in the sidebar (and under **More** on
the phone), with the plasmids in one tab and the primers in the other.

- **A plasmid** has a name, a length, a marker, where it came from, notes,
  and any number of projects it belongs to. Open one and the map is drawn
  from whatever it knows: the features you have given it, and the cut sites
  worked out from the sequence.
- **A sequence** arrives one of two ways. Either press **Sequence** and
  paste it in — plain bases, a FASTA entry, or a whole GenBank file, which
  also brings its features across — or drop the file itself in under **Map
  or sequence file**, which keeps the file *and* reads it.
- **A map image or a SnapGene file** goes in the same place. It is kept in
  the lab book folder under `plasmids/files`, the same way an experiment's
  blots are, so a 20 MB map never travels to the phone. SnapGene's own
  `.dna` format is binary, so Axolotl keeps the file but cannot read the
  features out of it — export it from SnapGene as GenBank (**File** →
  **Export** → **GenBank**) and drop that in as well if you want them.
- **Features** are deliberately light: a name, a range, a strand and a
  colour. A feature whose *To* is lower than its *From* runs over position 1,
  which is how a feature that crosses the origin is written.
- **Modification sites** (phosphorylation, glycosylation, acetylation,
  ubiquitination, myristoylation, disulfide, cleavage) are features too.
  Pick the kind, pick which coding sequence it sits in, and give the residue
  number — Axolotl works out which bases that is and ticks it on the map.
  There is also the option of giving a position in bases instead.
- **Restriction sites** come from the common bench set (49 enzymes: the
  usual cloning enzymes, the eight-base rare cutters, and BsaI, BsmBI and
  BbsI for Golden Gate). Press **Choose enzymes** to change which are
  shown. Below the list Axolotl gives the fragment sizes you would see on a
  gel, and which enzymes cut the plasmid exactly once.
- **Primers** live in the other tab: name, sequence, direction, what they
  bind, and which plasmids they belong to. The melting temperature is
  worked out from the sequence (nearest-neighbour, 0.5 µM primer, 50 mM
  salt — the figure a supplier quotes); type one in to override it. A primer
  whose sequence is found in a plasmid shows up on that plasmid's page with
  the position it binds, on either strand, even if it runs over the origin.

### 17.2 In the folder

A new `plasmids` folder appears in your lab book folder: one `.json` per
plasmid, a `primers` folder beside it, and `files` for the maps and sequence
files. As everywhere else, the folder is the master — the repository is
written up on the computer, and the phone reads it.

---

## Part 19 · Reagents and lots (one migration)

The update that adds **Reagents** (in the sidebar, under Cultures) needs one
SQL migration. **Run it before you record your first lot in a run**: until
then, reagents, lots and the lot a run used stay on the device and show up as
*Rejected* under Settings → Storage → Sync.

1. Merge the pull request on github.com (**Merge pull request** →
   **Confirm merge**) and wait for the deploy to finish (Actions tab, green tick).
2. Open <https://supabase.com/dashboard>, click your project, then **SQL
   Editor** in the left sidebar → **+ New query**.
3. On github.com, open
   `supabase/migrations/20261202140000_reagents.sql`, click the
   **Copy raw file** icon (two overlapping squares, top right of the file),
   paste it into the Supabase query, and click **Run**. It should say
   *Success. No rows returned*. Running it twice does no harm.
4. In the Axolotl app, click **Reload** when the "new version" bar appears.

What it adds: a `reagents` table, a `reagent_lots` table, and a `lot_id`
column on run entries. Nothing existing changes. In the Mac folder, reagents
are saved in a new `reagents/` folder (lots in `reagents/lots/`).

How it fits together, once:

- **Reagents → New reagent**, or **Chemical library → Add** for a chemical
  that should come with its molar mass. Then **Add lot** for each bottle, with
  its lot number and expiry date (and, if it keeps only so long once opened,
  "Use within").
- In the **protocol builder**, the Reagent element now searches your
  reagents as you type. Pick one and the step is linked to it.
- During a **run**, a linked reagent step lists that reagent's lots. Tap the
  one you used; it is written into the lab book with its lot number,
  supplier and expiry. An unopened bottle is marked open. A lot past its date
  can still be picked, and the run notes it as a deviation.
- Expired and soon-to-expire lots are listed on **Today** and under
  **Reagents → Expiring** (30 days ahead unless you change it per reagent).
- The **Molarity** calculator has a **Compound** box: type a name (NaCl,
  Tris, HEPES…) and it fills in the molecular weight from your reagents or the
  built-in library.

## Part 20 · The plasmid editor and the primer repository (one migration)

The update that turns **Plasmids** into an editor, and gives **Primers** a tab
of their own, needs one SQL migration. Run it before you fill in a primer's
vendor, stock or freezer place, or archive anything: until then those fields
stay on this device and show up as *Rejected* under Settings → Storage → Sync.

1. Merge the pull request on github.com (**Merge pull request** →
   **Confirm merge**) and wait for the deploy to finish (Actions tab, green tick).
2. Open <https://supabase.com/dashboard>, click your project, then **SQL
   Editor** in the left sidebar → **+ New query**.
3. Paste the SQL that came with the pull request (it is also in the repository
   at `supabase/migrations/20261204140000_plasmid_editor.sql`) and click
   **Run**. It should say *Success. No rows returned*. Running it twice does no
   harm.
4. In the Axolotl app, click **Reload** when the "new version" bar appears.

What it adds: an `archived_at` column on `plasmids` and on `primers`, and the
primer columns `purpose`, `modification`, `vendor`, `order_ref`, `stock_um`,
`location`, `ordered_at` and `arrived_at`. Nothing existing changes.

What it gives you:

- **Plasmids → Import files** reads SnapGene `.dna` files, GenBank, ApE and
  FASTA. The sequence, the shape, the features and (from a `.dna` file) the
  primers come in with the file, and the file itself is kept in the lab book
  folder under `plasmids/files`.
- A plasmid's page is now an editor with five tabs: **Map**, **Sequence**
  (the bases, both strands, with the features, cut sites and primers drawn
  over them — drag across them to select a range and add a feature or a new
  primer), **Enzymes**, **Features** and **Primers**. The bar above the tabs
  switches between circular and linear, and turns features, enzymes, primers
  and the other strand on and off.
- **Primers** is its own tab in the sidebar, with purpose, modification,
  vendor, order number, stock concentration, freezer place and the dates
  ordered and arrived. Which plasmids a primer binds is worked out from the
  sequence, never typed in.
- **Settings → Restriction enzymes** is where you add your own enzymes, one at
  a time (`SapI  GCTCTTC(1/4)`) or as a pasted list, and switch off the
  built-in ones you do not own.
- **Archive** on a plasmid or a primer takes it out of the repository.
  Settings → Repositories → **Plasmid and primer archive** is the only place
  it can be restored or deleted for good.

## Part 21 · Password reset and change (V2.6.0, reworked in V2.6.1, no migration)

Supabase sends the emails with its own default text. Nothing in the email templates needs editing, so no custom SMTP is needed. Everything is clicked in the browser.

**Forgot password** (sign-in screen → "Forgot your password?") emails a link. The link opens Axolotl, asks for the authenticator code as usual, then asks for the new password. A link works once, for an hour.

**Change password** (Settings → Security) emails a 6-digit code. Supabase's default "Reauthentication" email already shows the code.

Check these once:

1. Open your project at supabase.com, then **Authentication → URL Configuration**.
2. **Site URL** must be the app's address, `https://peckmanger.github.io/axolotl/`. The reset link lands there. If it is something else (for example `http://localhost:3000`), change it and **Save**.
3. Under **Authentication → Sign In / Providers → Email**, **Secure password change** can stay off. If you switch it on, Supabase asks for the emailed code on a change, which the app already does.

Limits of Supabase's built-in email, without custom SMTP:

- It only sends to addresses that are members of your Supabase organisation (**Organization settings → Team**). Your own address works if it is the one you log in to supabase.com with. Anyone else you invite needs adding to the team, or a custom SMTP.
- It sends only a few emails an hour for the whole project. If "Send the link again" says to wait, wait an hour.
- The emails can land in spam. They come from Supabase, called "Reset Your Password" and "Confirm reauthentication".

Profile pictures are kept on each account (its user metadata), so there is nothing to set up for them. Everyone gets a random animal the first time they open the app after this update, and can change it in **Settings → Security**.

## Part 22 · If the demo page asks you to sign in

The app installs a service worker for `/axolotl/`, and until V2.12.1 it
answered every address under that path with the app's own page — the public
demo at `/axolotl/demo/` included, so the demo showed the sign-in screen.
V2.12.1 tells the worker to leave `/demo/` alone.

Until V2.13.2 a browser that still held the old worker kept doing it, because
a new worker only took over once no Axolotl page was open anywhere — and a
phone or a pinned tab is never closed. From V2.13.2 the new worker takes over
as soon as it has downloaded.

So if you are still looking at the sign-in screen at the demo address, once
per browser:

1. Open https://peckmanger.github.io/axolotl/demo/ (still the wrong page).
2. Reload it. On the iPhone, pull the page down; on the Mac, ⌘R.

The second load is the demo, and it stays that way. If a browser has an
Axolotl window open from before, do this in that browser too.

A browser that has never opened the app, and every other device, shows the
demo correctly straight away.

## Part 23 · Personal storage (V2.13.0)

V2.13.0 adds your own freezers, the boxes in them and the samples in the
boxes, so it needs three new tables. Run the SQL once:

1. Open the Supabase dashboard → your project → **SQL Editor** → **New query**.
2. Paste the contents of `supabase/migrations/20261220100000_samples.sql`.
3. Press **Run**. It is safe to run more than once.

What it makes:

* `storage_units` — a freezer, fridge, nitrogen tank or shelf, with the lab's
  own name ("F3") and a type.
* `sample_boxes` — one box in one unit, with its grid (9 × 9 is the usual
  cryobox) and where in the unit it sits.
* `samples` — one tube. `number` is permanent and never reused, so S-0248
  means the same tube for ever; `own_ref` is your own label beside it.

Each table is yours alone (row-level security on the owner), needs the second
factor, and allows no deletes: rows are retired with `deleted_at`, because a
number that has been handed out must stay handed out. A box can only sit in
one of your own freezers, a sample only in one of your own boxes, and two
tubes cannot share a position.

## Part 24 · What a run made, concentrations and lineage (V2.14.0–V2.16.0)

A finished run now offers everything it made, and a tube that you keep
remembers where it came from. That needs one more migration. Run the SQL once:

1. Open the Supabase dashboard → your project → **SQL Editor** → **New query**.
2. Paste the contents of `supabase/migrations/20261222090000_sample_lineage.sql`.
3. Press **Run**. It is safe to run more than once.

What it changes:

* `samples` gains where it came from (`from_run`, `from_step`, `made_as`), what
  it measured (`conc_ng_ul`, `a260_280`, `measured_on`), the plasmid it is a
  prep of (`plasmid_id`), the tube it was split off (`parent_id`), how often it
  has been thawed (`thaw_count`) and a free-text `access_note`.
* `sample_events` — one line of a tube's history: made, moved, measured, split,
  taken out, put back, used, retired or a note. Insert only, so a history can
  be added to but never rewritten.
* `run_entries` accepts an `outputs` entry, which is how a run remembers which
  of the things it made were kept and which stayed intermediates. That entry is
  what stops the sheet asking twice.

A tube can only be split off one of your own tubes, and `thaw_count` cannot go
negative. Everything is yours alone and needs the second factor, as before.

## Part 25 · Instruments (V2.20.0)

V2.20.0 turns the machines in the lab into records of their own — the plate
reader, the centrifuge, the water bath — so a protocol step can point at the
actual machine it was run on. It needs one new table. Run the SQL once:

1. Open the Supabase dashboard → your project → **SQL Editor** → **New query**.
2. Paste the contents of `supabase/migrations/20261222120000_instruments.sql`.
3. Press **Run**. It is safe to run more than once.

What it makes:

* `instruments` — one machine: name, kind (centrifuge, incubator, microscope
  and ten others), manufacturer, model, serial number, where it lives, when it
  was last serviced and when the next service is due, and whether it is out of
  action.

It is yours alone (row-level security on the owner), needs the second factor,
and is never deleted outright: a machine you retire keeps its `deleted_at`
date, so old runs still name the machine they were run on. Nothing else needs
a migration for V2.21.0 to V2.24.0 — the sequence, PCR, digest, Gibson and gel
elements all live inside the protocol's own JSON.


## Part 26 · Recipes, parasite stages, deleting for good, cloud usage (V2.26.0–V2.30.0)

Four migrations, in this order. Each one is safe to run more than once. For
each: Supabase dashboard → your project → **SQL Editor** → **New query** →
paste the file → **Run**.

1. `supabase/migrations/20261222140000_recipes.sql` — the `recipes` table
   behind the new Recipes tab: what a medium, buffer, solution or gel is made
   of, the batch it is written for, how it is stored and how long it keeps.
   Yours alone, second factor required, archived rather than deleted.
2. `supabase/migrations/20261222150000_parasite_stages.sql` — adds
   `culture_lines.parasite_line`, one nullable column, so a culture can say
   which life cycle it follows. The stages themselves are a setting, not a
   table, so there is nothing else to run.
3. `supabase/migrations/20261222160000_archive_deletes.sql` — lets you really
   delete your own rows in the repositories (recipes, reagents, reagent lots,
   plasmids, primers, instruments, storage units, boxes and samples). Until now
   **Delete for good** only hid the row on this device; the row stayed in the
   cloud. Histories stay protected: sample events, run entries and settings
   still cannot be deleted.
4. `supabase/migrations/20261222170000_cloud_usage.sql` — a `storage_usage()`
   function that reports how many rows and bytes you hold, per kind. Settings →
   Backup and security reads it to draw the usage bar. It only ever counts your
   own rows. Since V2.36.2 the bar is your share of the plan: half for the
   admin, the other half divided equally over everybody else.

V2.27.0 (prep-ahead) needs no migration: it is computed from the plan.

### The restore drill

A backup is only real once you have restored one. Settings → **Backup and
security** → **Download a backup** writes a single zip: every record as JSON,
every run and protocol version as Markdown, and every attachment and sequence
file from the Mac folder. The zip carries its own README with the drill and the
lost-device steps. Do the drill once now and once a year:

1. Download a backup.
2. Open the zip and read one run's Markdown file. It should read as the lab
   book does, with no app needed.
3. Keep the zip somewhere that is not the Mac folder and not Supabase.

The app reminds you when the newest backup is more than 30 days old and there
has been work since; the interval is in the same screen.

## Part 27 · Papers (V2.31.0)

There is no SQL to run. The Papers tab lives on the computer only: its
records, PDFs, annotations and settings are files in the Axolotl folder, and
none of them is sent to Supabase, not even the titles.

* **Where it is.** Under **More** in the sidebar. To give it one of the seven
  places, use Settings → **Sidebar**. The phone does not list it.
* **What is where in the folder.** `papers/` holds one file per paper,
  `papers/files/` the PDFs, `papers/marks/` the annotations,
  `papers/folders/` and `papers/settings/` the rest. The PDF you added is never
  changed: annotations are drawn over it, and **Save a copy with annotations**
  writes them into a new PDF.
* **What goes online.** Looking up a DOI, a PubMed number or a pasted reference
  asks Crossref and Europe PMC for the details. The request holds that text and
  nothing about you. Settings → **Papers** turns it off.
* **What does sync.** A quote you send to a protocol, an experiment or a note
  becomes text in that record and syncs with it.
* **From Zotero.** File → Export Library → **Zotero RDF**, with Export Files
  and Export Notes ticked. In Papers, **Import library** and choose the folder
  Zotero made.
* **From EndNote.** File → Export → **XML**. In Papers, **Import library**,
  choose that file and then the library's `.Data` folder for the PDFs. EndNote
  leaves its groups out of the export, so there are no folders to bring.
* **Backup.** Papers are in the zip from Settings → Backup and security, and a
  tick box there leaves the PDFs out when the zip gets too large.

**Instruments** no longer has a tab: it is under Settings → **Instruments**.

## Part 28 · Labs, people and invitations (V2.32.0)

Run `supabase/migrations/20261223120000_labs.sql` in the SQL editor **before**
merging. Its last line prints who the first admin is: the oldest account. If
that is not you, stop there and do not invite anybody yet.

The server function `people` goes up by itself when the pull request is merged,
with the same GitHub action as notifications, now called **Deploy the server
functions** (Actions tab). It needs the two secrets from Part 15.3.

* **Your first lab.** Settings → **Admin** → **New lab**. Then **Change** beside
  your own name and choose the lab.
* **Inviting somebody.** Settings → **Admin** → **Invite someone**. You get a
  code and **Copy the message**, which holds the link. Send it yourself; nothing
  is emailed. It works once, for that address, for seven days.
* **Somebody is locked out.** **Change** beside their name → **Make a reset
  code**, and tick the box if the authenticator is lost too. It works for a day.
* **Somebody leaves.** **Change** → **Deactivate**. They cannot sign in and
  nothing is deleted. Do not delete the account in the Supabase dashboard: that
  would delete all of its records, and it is refused while the lab uses any.
* **The lab library.** A protocol, recipe, reagent, plasmid, primer, culture or
  instrument has **Put it in the lab library** on its page. Settings → **You and
  your lab** can do that by itself for new ones, kind by kind; it is off until
  you tick it.
* **Whose folder.** An item stays in its owner's folder and counts towards its
  owner's cloud use. A labmate sees and uses it in the app, and it is never
  written into their folder. The original file of a plasmid (.dna) stays with
  the owner; the map and the sequence are shared.
* **Older versions of the app** only ever ask for your own records, so a device
  that has not been updated yet shows no lab items and cannot disturb them.

## Part 29 · The guided sign-up (V2.33.0)

No SQL and nothing to set up. It needs Part 28 to be done: the invitation code
is checked by the server function `people`.

* **Who sees it.** Anybody who opens Axolotl in a browser where nobody has
  signed in before. **I already have an account** goes to the usual sign-in, and
  **I am new here** on that page comes back.
* **The seven steps.** Welcome, stay signed in, install, open the app, account,
  second factor, name and lab. The place is kept in the browser, so the
  installed app carries on where the browser tab stopped.
* **On a phone** it is three steps: welcome, install, open. The account is made
  on a computer first, because an app on an iPhone's home screen does not share
  anything with Safari.
* **Looking at it yourself.** Settings → **Admin** → **Preview the sign-up**,
  as on a computer or as on a phone. Nothing is created or sent.
* **Asking for another lab.** In the last step, or later in Settings → **You and
  your lab** → **Ask to join**. Admins get the line "1 person waits for a lab"
  above the sync line, within about ten minutes, and answer it in Settings →
  **Admin** with **Move them** or **No**.
* **Before inviting a labmate**, go through it once with a second email address
  of your own. Installing on a real Mac, PC and iPhone cannot be tested
  beforehand.

## Part 30 · Sharing (V2.34.0)

Run `supabase/migrations/20261223180000_sharing.sql` in the SQL editor
**before** merging, and after the labs one from Part 28. It adds one table,
`shares`, and the rules for who may read and change what.

* **Sharing something.** Open a protocol, an experiment or a project and choose
  **Share**. Pick one or more people, then:
  * **Send a copy.** They get their own, numbered in their own series, and it
    has nothing to do with yours any more. The plasmids and primers it uses go
    along unless you untick them; somebody who has one already keeps theirs.
    A copy that was accepted cannot be called back.
  * **Collaborate.** There is one of it and you both work on it. When two people
    change the same thing, the last save counts.
* **Your calendar.** Calendar → **Share**. They see all of it and cannot change
  it. Each calendar shared with you has its own tick above your calendar.
* **Being asked.** A line above the sync line says that somebody wants to share
  something. Until you accept you see only its title and who sent it.
* **Shared with me** is under **More**. Settings → **Sidebar** can give it one of
  the seven places. One section per person; **Shared by me** shows what you gave away and
  has **Stop**.
* **Shared projects** also appear on the Projects page, as C1, C2 and so on.
  Their experiments are C1-0-1 for you and keep their normal number for the owner.
* **What stays private.** Notes, to-dos, storage boxes and working hours, unless
  a note or a to-do is filed in a project you share. Papers and attachments
  cannot be shared.
* **What only the owner can do.** Sign, delete, archive, start a run, and change
  the notes and to-dos in a shared project. Runs are there to read until the
  SQL of Part 31 has been run; from then on people can work in them.
* **Folders.** Shared things stay in their owner's folder and count towards the
  owner's cloud use. They are never written into the other person's folder, and
  they are not offloaded while they are shared.
* **Stopping.** It goes from the other person's devices the next time they sync.
  What they changed offline and had not synced by then is lost.
* **Copies are made by a computer.** Accept one on the phone and it appears once
  your computer has synced.

## Part 31 · Working together (V2.35.0)

Run `supabase/migrations/20261224090000_together.sql` in the SQL editor
**before** merging, and after the sharing one from Part 30. It adds one table,
`witnesses`, two columns, and the rules for joint runs, witnesses and handovers.

**One run, several people**

* In a run, **Add people** asks somebody to work on that experiment with you. It
  is the same as Share → Collaborate; a shared project counts for every
  experiment in it. They open it from **Shared with me**, where it says
  **Running now**.
* Everybody can tick steps, start timers, fill in values and write notes. Each
  one shows who made it and when, on the step, in the outline and in the export.
  The server writes the name, so nobody can write under somebody else's.
* Only the owner starts, finishes or abandons a run. The record is in the
  owner's folder and in nobody else's.
* While a joint run is open, it looks for what the others did every ten seconds.
  Without a connection you carry on, and your entries follow later, also when
  the owner has finished the run by then. Once the experiment is signed,
  nothing more is taken.
* A timer rings for whoever started it, and for the owner of the run.

**A witness**

* After signing an experiment, choose a person under the signature and press
  **Ask to witness**. They do not need to be on the experiment, and it is better
  if they were not.
* They get a line in the alert area, read the whole record, and choose **Sign as
  witness** or **Decline**. This needs a connection.
* Their name and the time appear under your signature and in the export. It
  cannot be typed in or taken away, and corrections still work as before.

**When somebody leaves**

* Settings → **Admin** → the person → **Deactivate**, then **Hand over**. Choose a
  successor and either all work or only what is in the lab library. You see how
  much it is before you confirm.
* Project numbers stay as they are, because they are on tubes and in signed
  records, so the successor may have two projects with the same number. The
  handed-over one says **From** and the name.
* Not handed over: unfiled notes and to-dos, the calendar, samples and their
  storage boxes, and papers. Attached files are only in the leaver's folder:
  copy that folder before the computer is wiped.
* A project that was moved out of the cloud after two months is only in the
  leaver's folder too. The page says so; let them back in and press **Bring back
  to phone** first.

## Part 32 · Papers: several at once, and links in PDFs (V2.36.0)

Nothing to set up, and no SQL.

* **Several papers at once.** Tick the boxes in front of the papers, or the one
  in the header for all that the table shows. Shift-click takes a range,
  Cmd-click adds one. A bar then offers folder, tags, relevance, status, type,
  export and delete. **Undo** appears after each change, and deleted papers stay
  in Settings → **Archived and deleted**.
* **Columns that stay.** Folders and tags on the left, the table, and the details
  on the right each scroll by themselves.
* **Views you made** have a × beside their name that deletes them (V2.36.1). No paper
  is deleted with it.
* **The PDF icon** in front of a paper means that it has a PDF. Click it to open it.
* **Links in a PDF.** Click a citation or a figure's name and it opens in a new
  tab at that place. A web link opens in the browser. Switch it off in Settings →
  **Papers**.
* Axolotl uses the links the publisher put into the file. A PDF without them, such
  as a scan and some journals' files, has nothing to click. Where a link is there
  but its target is missing, Axolotl looks for the caption or the numbered
  reference in the text, and says so if it finds none.

## Part 33 · Mouse House, first part (V2.M1.0)

**Run the SQL first.** Supabase → SQL Editor → paste
`supabase/migrations/20261223090000_mouse_house.sql` → Run. It makes three
tables, `mouse_cages`, `mice` and `mouse_events`, and counts them in
Settings → Backup and security. Safe to run twice.

* **Mouse House** is a new place in the sidebar. Hide it, or move it, in
  Settings → Sidebar, like any other.
* **Cages** stand on a shelf, drawn from the front. Click one and it comes
  forward and shows the mice in it, a card each. A cage with only one mouse in
  it gets a red mark, and the mouse is listed under **Needs you**.
* **Numbers.** A cage is C-001 upwards and a mouse M-0001 upwards. Axolotl
  gives them, they never change, and they are never used again. Your own lab
  number sits beside them.
* **Marking.** Which mouse is which inside a cage: tail stripes, 1 to 3, drawn
  on the card. The next free stripe is suggested when you add a mouse. Ear
  clipping is not offered: the numbering differs between facilities, and
  Axolotl will not guess yours. The groundwork for it is in place, so say the
  word and bring your facility's chart.
* **Moving a mouse.** Drag its card, or its row in the table, onto another
  cage. It asks first when the cage would go over your limit, when the old
  cage would be left with one mouse, or when two in a cage would share a
  marking. It never refuses.
* **The history** of a mouse is written by the app: added, moved, every field
  that changed, and the notes you add. It can only be added to — the database
  grants no change and no delete — so it is a record the facility can be shown.
  A correction is a new line under the old one.
* **Codes.** Every mouse and every cage has a QR code that the phone's own
  camera opens, and a Code 128 barcode of its number. Copy the address, or
  download the code as a picture.
* **Print card / CSV.** A card on A5 with the facts, the marking and both
  codes, through the print dialogue, which is also how it is saved as a PDF.
  CSV holds one column per fact.
* **Settings → Mouse House**: how many mice a cage holds, the marking scheme,
  and whether each warning shows.
* Mice are yours alone. They are not in the lab library, they are not shared,
  and a handover leaves them with you, as with your samples.
* The rest came in the second part, below.

## Part 34 · Mouse House, second part (V2.M2.0)

**Run the SQL first.** Supabase → SQL Editor → paste
`supabase/migrations/20261225140000_mouse_house_two.sql` → Run. It adds seven
columns to `mice` and makes two tables, `mouse_readings` and `mouse_discards`,
and counts them in Settings → Backup and security. Safe to run twice.

* **The Mice element.** In the protocol builder, under **Animals**, an element
  that names the mice a protocol works on, splits them into study groups, and
  says what they are given: the infecting parasite, the cell line, and whether
  that line came from a transfection. Tick **This step is the infection** and
  the day the run starts becomes day 0 for those animals.
* **Starting a run links them.** The mice named by the element are put on the
  study, linked to the experiment, given their group and their day 0, and a
  line goes into each one's history. Starting the same protocol again changes
  nothing and writes nothing twice; day 0 is never moved. The experiment page
  has a **Mice** section, with a button for the case where the element changed
  after the run began.
* **Parasitaemia.** A mouse's page takes a count, the stage, the blood taken
  and a note. The chart is the culture chart: the counts joined by a solid
  line, then a dashed estimate through now and up to two days ahead, at the
  rate measured between the last two counts. A count older than three days is
  shown as it was read rather than carried forward.
* **The endpoint** is the count above which a mouse should come off the study
  soon. You set it in Settings; a single mouse can have its own. At or above
  it, the page says so and so does the Notification Center. "Near" means the
  estimate reaches it within a day.
* **Tail bleeds** are due at the interval you set, counted from the last bleed
  or from the day of infection. While the experiment is running the next one
  goes on the calendar; the entry disappears when the experiment finishes or
  the mouse leaves. That is the mouse's own calendar: it exists only while a
  study does.
* **Reuse after a transfection.** A mouse given a transfected line that has
  never been positive can be used again after six weeks, which is settable. A
  single positive count ends that for good, and the page says when it was.
* **The discard log** is the legal record: the day it happened, the reason, the
  method, who carried it out, the approval or licence number, the witness and
  where the carcass went. Writing it takes the mouse off the list and out of
  its cage, keeping its number, history and counts. Nothing in the log can be
  changed or removed — the database grants no update and no delete — so a
  correction is a new line that names the line it corrects, and both are shown.
  **CSV** writes the log out, corrections and all.
* **Settings → Mouse House** gained the endpoint, the bleed interval, the weeks
  before reuse, and the switch for the endpoint warning.
* Readings and the discard log are yours alone, like the mice themselves, and
  they are in the backup under `mice/readings` and `mice/discards`.
