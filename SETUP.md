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
| 8 | Put it online with Netlify, install on Mac and iPhone | everyday use |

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
3. **Public** or **Private**: your choice. There are no secrets in the code. Netlify works with both.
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

## Part 8 · Put Axolotl online with Netlify (Mac app and iPhone)

Once this is done, Axolotl lives at an address like `https://axolotl-paul.netlify.app`.
You install it from there on the Mac **and** the iPhone, and you no longer need Terminal
running. Every `git push` to GitHub updates it automatically within a minute or two.

### 8.1 Let Netlify read your GitHub repo

1. In Netlify, go to your team's **Projects** page (Netlify calls a site a "project"; older screens say "Sites").
2. Click **Add new project** → **Import an existing project**.
3. Under *Connect to Git provider*, click **GitHub**.
4. A GitHub window opens: **Authorize Netlify**.
5. Netlify then lists repositories. If `axolotl` isn't listed, click **Configure the Netlify app on GitHub**
   (link under the list) → choose your account → under *Repository access* pick
   **Only select repositories** → select `axolotl` → **Save** (or **Install**). You return to Netlify
   and `axolotl` now appears. Click it.

### 8.2 Build settings

On the *Review configuration* page:

| Field | Value |
|---|---|
| Branch to deploy | `main` |
| Base directory | leave empty |
| Build command | `npm run build` |
| Publish directory | `dist` |
| Functions directory | leave as is |

Then click **Add environment variables** (on the same page) and add three, one per row:

| Key | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://abcdefghijklmnopqrst.supabase.co` (same as in `.env.local`) |
| `VITE_SUPABASE_ANON_KEY` | your publishable key (same as in `.env.local`) |
| `NODE_VERSION` | `22` |

Never add the secret / service_role key here.

Click **Deploy axolotl**. The deploy takes 1–2 minutes. **You see** *Published* with a green
tick, and an address like `https://wonderful-name-123456.netlify.app`.

| If you see | Do |
|---|---|
| Deploy failed, log mentions `Node.js version` or `vite requires` | `NODE_VERSION` is missing. Project configuration → Environment variables → add it → Deploys → **Trigger deploy** → **Deploy site**. |
| Site opens on the **Connect Supabase** page | An environment variable is missing or misspelt. Fix it, then **Trigger deploy** (variables only apply to new deploys). |
| "Invalid API key" when signing in on the online app | The Netlify `VITE_SUPABASE_ANON_KEY` is cut off, has quotes/spaces, or belongs to another Supabase project. Paste it again with Supabase's copy button, then **Trigger deploy** → **Clear cache and deploy site**, close every Axolotl window, reopen. |
| Reloading a page like `/settings` gives "Page not found" | `public/_redirects` is missing from your repo. On GitHub: **Add file** → **Create new file**, name `public/_redirects`, content `/*  /index.html  200`, **Commit changes**. Netlify redeploys by itself. |

### 8.3 Give it a nicer name (optional)

**Project configuration** → **General** → *Project details* → **Change project name** →
e.g. `axolotl-paul` → **Save**. The address becomes `https://axolotl-paul.netlify.app`.
Do this **before** 8.4, because Supabase needs the final address.

### 8.4 Tell Supabase the new address

Supabase → **Authentication** → **URL Configuration**:

1. **Site URL**: change to your Netlify address, e.g. `https://axolotl-paul.netlify.app` → **Save**.
2. **Redirect URLs** → **Add URL** → `https://axolotl-paul.netlify.app/**` → **Save**.
   Keep the `localhost` entries; they don't hurt.

This makes the confirmation and password emails open the online app.

### 8.5 Install on the Mac (no Terminal needed)

1. Open your Netlify address in **Chrome**.
2. Sign in with your email, password and authenticator code. (The online app is a separate
   "site" from `localhost`, so it asks you to sign in again once.)
3. Click **Choose folder** and pick the **same** iCloud folder as before. Axolotl recognises it
   and carries on with it.
4. Install it: the install icon at the right end of the address bar, or ⋮ → **Cast, save and share**
   → **Install page as app…** → **Install**.
5. If you installed the `localhost` version in Part 7, remove it: open it, ⋮ (top right of its
   window) → **Uninstall Axolotl**.

From now on open Axolotl from Launchpad or the Dock. Terminal is only needed when you're
trying out changes before pushing them.

### 8.6 Install on the iPhone

1. Open your Netlify address in **Safari** (not Chrome; only Safari can add web apps to the Home Screen properly).
2. Tap **Share** (square with an arrow) → scroll → **Add to Home Screen** → **Add**.
3. Open Axolotl from the Home Screen and sign in with your password and authenticator code.
4. **More** (bottom right) → *Storage & security* should say *Phone · run-time view*.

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
| Supabase project paused | Free projects pause after 7 days unused. Dashboard → **Restore project**. Nothing is lost. |
