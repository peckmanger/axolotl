# Setting up Axolotl on your Mac

This takes about 30–45 minutes the first time. Do the parts in order. Every command
goes into the **Terminal** app (Applications → Utilities → Terminal). Paste a line and press Return.

What you end up with:

- the code on your Mac and on GitHub,
- a Supabase project (EU) that holds your account and the phone's synced view,
- Axolotl running on your Mac in Chrome, installed as an app.

Putting it on your iPhone needs it hosted on the web. That is Part 7 and can wait.

---

## Part 1 · Install the tools (once)

**1. Git.** Type `git --version`. If a window offers to install the "command line
developer tools", click **Install** and wait. If it prints a version number, you already have it.

**2. Node.js.** Go to **nodejs.org**, download the **LTS** installer for macOS, and run it.
Then close Terminal, open it again, and check:

```bash
node --version     # should print v22 or newer
npm --version
```

**3. Chrome** (or Edge). Safari can't open folders for web apps, so the Mac side of Axolotl needs Chrome or Edge.

---

## Part 2 · Get the code onto your Mac

**1.** In the project, download **`axolotl-app.bundle`** (attached in the thread). It lands in
`Downloads`. This one file holds the code and its full history.

**2.** Turn it into a folder in your home directory:

```bash
cd ~
git clone ~/Downloads/axolotl-app.bundle axolotl
cd axolotl
npm install
```

`npm install` downloads the libraries the app uses (a couple of minutes, ~200 MB in a
`node_modules` folder that is never uploaded anywhere).

**3.** Check that everything works before going further:

```bash
npm test
```

You should see `Tests  105 passed`.

**4.** Try it without any server (optional, fun):

```bash
npm run dev:demo
```

Open **http://localhost:5173** in Chrome. Make an account, scan the QR code with your phone's
authenticator app, and click around. Nothing leaves the browser in demo mode.
Press **Ctrl + C** in Terminal to stop it.

---

## Part 3 · Put it on GitHub

**1.** On **github.com**, click **+** (top right) → **New repository**.
- Name: `axolotl`
- Public or private: your choice. Public is fine: there are no secrets in the code.
  Never put lab data or your protocol folder in it.
- **Do not** tick "Add a README", ".gitignore" or "license". It must be empty.
- Click **Create repository**.

**2.** GitHub shows the address, like `https://github.com/YOURNAME/axolotl.git`. Then, in Terminal, from the `axolotl` folder:

```bash
git remote set-url origin https://github.com/YOURNAME/axolotl.git
git push -u origin main
```

If it asks you to sign in, a browser window opens; approve it. If it asks for a password in
Terminal, GitHub wants a **personal access token** instead: github.com → Settings → Developer
settings → Personal access tokens → Tokens (classic) → Generate, tick `repo`, and paste
the token as the password.

From now on, `git add -A && git commit -m "what changed" && git push` saves and uploads changes.

---

## Part 4 · Create the Supabase project

**1.** Go to **supabase.com** → sign in → **New project**.
- Name: `axolotl`
- Database password: click **Generate**, then **save it in your password manager**. It
  can't be shown again and you need it in Part 5.
- Region: **Central EU (Frankfurt)**
- Plan: Free. Click **Create new project** and wait ~2 minutes.

**2. Sign-in settings** (left sidebar → **Authentication**):

| Where | Set |
|---|---|
| Sign In / Providers → **Email** | Enabled. **Confirm email**: on. **Minimum password length**: `12`. Save. |
| **Multi-Factor** (or Sign In / Providers → MFA) | **TOTP (App Authenticator)**: Enabled. Max factors: 10. Save. |
| **URL Configuration** → Site URL | `http://localhost:5173` |
| URL Configuration → Redirect URLs | add `http://localhost:5173/**` and `http://localhost:4173/**` |

(The confirmation email link sends you back to the Site URL, so it must point at where the app runs.)

**3. Your keys** (left sidebar → **Project Settings** → **API** / **API Keys**). You need three values:

| Value | What it is | Where it goes |
|---|---|---|
| **Project URL**, like `https://abcdxyz.supabase.co` | the server address | `.env.local` (Part 6) |
| **anon / public** key (long, starts `eyJ…`, or `sb_publishable_…`) | safe in the app, because the database rules protect the data | `.env.local` (Part 6) |
| **service_role / secret** key | full access, bypasses every rule | **nowhere in the code.** Only for the optional test in Part 8. Never commit it, never paste it into chat. |

The part of the Project URL before `.supabase.co` (here `abcdxyz`) is your **project ref**.

---

## Part 5 · Upload the database and the recovery-code function

Two things go to Supabase: the **database tables and rules**, and a small **edge function** that
handles recovery codes when you lose your phone. Both are done from Terminal, in the `axolotl` folder.

**1. Log the Supabase tool in** (opens the browser once):

```bash
npx supabase@latest login
```

**2. Connect this folder to your project** (replace `abcdxyz` with your project ref; it asks for the database password from Part 4):

```bash
npx supabase@latest link --project-ref abcdxyz
```

**3. Create the tables and security rules:**

```bash
npx supabase@latest db push
```

It lists `20261129000000_init.sql` and asks to confirm. Type `y`.

> No Terminal? Alternative: in the dashboard, **SQL Editor** → **New query**, open
> `supabase/migrations/20261129000000_init.sql` in TextEdit, copy all of it, paste, **Run**.
> It should say "Success. No rows returned". Run it **once** only.

**4. Deploy the recovery-code function:**

```bash
npx supabase@latest functions deploy redeem-recovery-code
```

**5. Check:** dashboard → **Table Editor** should show `calendar_events`, `mfa_recovery_codes`,
`profiles`, `projects`, `protocol_versions`, `run_entries`, `runs` and `tasks`, each marked
**RLS enabled**. **Edge Functions** should list `redeem-recovery-code`.

---

## Part 6 · Add your keys and run it for real

**1.** Create your private settings file from the example:

```bash
cp .env.example .env.local
open -e .env.local
```

**2.** TextEdit opens it. Fill in the two values from Part 4 and set demo off:

```
VITE_SUPABASE_URL=https://abcdxyz.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...your anon key...
VITE_DEMO=0
```

Save and close. `.env.local` is listed in `.gitignore`, so git never uploads it.

**3.** Run:

```bash
npm run dev
```

Open **http://localhost:5173** in Chrome:

1. **Create account** with your email and a 12+ character password.
2. Open the **confirmation email** and click the link.
3. **Sign in.** Scan the QR code with your authenticator app (Apple Passwords, 1Password,
   Google Authenticator…) and type the 6-digit code.
4. **Save the 10 recovery codes** (Download .txt, put it in your password manager or print it).
5. Click **Choose folder** in the black bar and pick (or create) a folder in **iCloud Drive**,
   e.g. `iCloud Drive/Axolotl`. Allow Chrome to view and edit it.

Then go to **Storage & security**. It should say *Folder: Connected* and *Synced just now*.

---

## Part 7 · Install it as an app

**On the Mac (now):** build the app version and run it:

```bash
npm run build
npm run preview
```

Open **http://localhost:4173** in Chrome. Click the **install icon** at the right end of the address
bar (a screen with an arrow), or ⋮ menu → **Cast, save and share** → **Install page as app**.
Axolotl then opens in its own window and appears in Launchpad. After a Chrome restart it may ask
once to allow folder access again. That is normal; click **Allow access** in the orange bar.

**On the iPhone (later, needs hosting):** the phone needs a real `https://` address. The
easiest is **Netlify** or **Vercel** (both free):

1. Sign in with GitHub → **Add new site / project** → import the `axolotl` repo.
2. Build command `npm run build`, output folder `dist`.
3. Add the environment variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (same as `.env.local`).
4. Deploy. You get an address like `https://axolotl-xyz.netlify.app`.
5. In Supabase → Authentication → URL Configuration, add that address to Redirect URLs
   (with `/**` on the end) and, if you like, make it the Site URL.
6. On the iPhone, open the address in **Safari** → Share → **Add to Home Screen**.

Every `git push` then updates the hosted app automatically.

---

## Part 8 · Optional: test sign-in against your real Supabase

This creates a throwaway user, enrols TOTP with a generated code, checks that the database
refuses access until two-factor is done, then deletes the user. It's safe on your project
while it holds no lab data:

```bash
LIVE_SUPABASE_URL=https://abcdxyz.supabase.co \
LIVE_SUPABASE_ANON_KEY=eyJ...anon... \
LIVE_SUPABASE_SERVICE_ROLE_KEY=eyJ...service_role... \
npm run test:live
```

Typing the keys on the command line keeps them out of every file.

---

## If something goes wrong

| You see | Do |
|---|---|
| "Connect Supabase" page | `.env.local` is missing or misnamed, or the dev server was started before you saved it. Stop with Ctrl + C and run `npm run dev` again. |
| "Confirm your email first" | Click the link in the confirmation email (check spam). |
| Confirmation link opens a page that doesn't load | Site URL / Redirect URLs in Part 4 don't match where the app runs. |
| "That code is not right" | Check the iPhone's time is set automatically, then wait for the next code. |
| Lost your phone | Sign in with your password, choose *Lost your phone? Use a recovery code*, then set up a new authenticator. |
| "Sync problem" after editing a locked protocol | Locked protocols can't change (that's the lab-book rule). Make a new version instead; discard the rejected change under Storage & security. |
| `db push` says the migration already ran | Fine, nothing to do. |
| Supabase project paused | Free projects pause after 7 days unused. Dashboard → **Restore project**. No data is lost. |
