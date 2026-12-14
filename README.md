# Canasta Club — Live Multiplayer Tournament Brackets

A Jackbox-style, mobile-first multiplayer web application for hosting and playing live **Canasta tournaments** on the **Firebase Free Tier (Spark Plan)**—with no accounts, no passwords, and no paid cloud compute required.

## Highlights

- **Jackbox-Style Join Flow:** Host creates a room and gets a 4-character game code (plus a one-click shareable join link). Players join directly from their smartphones with the code and their display name—backed silently by Firebase Anonymous Authentication for seamless reconnection across browser refreshes and phone lock/unlock.
- **4-Player (2v2) & 6-Player (2v2v2) Modes:** Supports arbitrary player counts with no hard player or table caps, host-managed guests (for players without phones), and host-as-player participation.
- **Fast Client-Side Bracket Engine (Web Worker):**
  - Guarantees **unique teammates** whenever mathematically feasible (and warns the host while minimizing repeats when mathematically unavoidable).
  - Optimizes for **100% pairwise player interaction** with optional early exit once everyone has shared a table (including an explicit toggle for single-table 4- or 6-player groups).
  - Reliably solves tight constrained counts (such as 12 players in 4-player mode and 18 players in 6-player mode) in milliseconds without freezing smartphone UIs.
  - Balances games played, sitting byes, and repeat opponents evenly across all players.
- **Equal Scored Rounds & Blind Playing Byes:**
  - Automatically assigns **Blind Playing Byes** whenever total active seats aren't evenly divisible by the player count so every player finishes with the exact same number of scored rounds.
  - **Zero Premature Leakage:** Unrevealed Playing Byes and future rounds are isolated in a host-only Firestore subcollection (`tournaments/{code}/hostSecrets/schedule`) enforced by `firestore.rules`. Public round documents never include Playing Byes until the host finalizes the round, and live standings strictly exclude active rounds.
  - **Independent Partner Scoring:** A Playing Bye affects only the individual assigned to it; their partner still receives full credit for the win and Margin of Victory.
- **Phone Score Entry, Integrity & Standings:**
  - Supports negative Canasta scores (including a one-tap `+/−` toggle for mobile keypads).
  - Prevents accidental duplicate/conflicting submissions via atomic transactions, lets tablemates flag discrepancies for host review, and lets the host enter or override any table's score at any time.
  - Ranks players strictly by **Total Wins**, broken by **Total Margin of Victory in Wins** (never raw points; losses contribute 0; negative scores subtracted algebraically; exact first-place ties handled gracefully as split wins with 0 MOV).

---

## Quick Start (Local Development & Multi-Tab Demo Mode)

```bash
npm install
npm run dev
```

If `.env.local` is not configured yet, the app automatically starts in **Local Multi-Tab Demo Mode** (`localStorage` + `BroadcastChannel`), allowing you to open two browser tabs side by side—one as **Host** and one as **Player**—and test the entire live tournament lifecycle immediately.

### Run Automated Tests & Build

```bash
npm test
npm run build
```

---

## Deploying to Firebase (Free Spark Plan — Step-by-Step Guide)

This guide assumes no prior experience with Firebase. Everything runs on the **free Spark plan** (no credit card required).

### Step 1: Create a Firebase Project
1. Go to [https://console.firebase.google.com/](https://console.firebase.google.com/) and sign in with your Google account.
2. Click **Create a Firebase project** (or **Add project**).
3. Enter a project name (for example, `canasta-club`). Notice the lowercase **Project ID** shown underneath (for example, `canasta-club-12345`)—you'll use this later. Click **Continue**.
4. You can toggle **Google Analytics** **off** (not needed for this app) and click **Create project**.
5. Wait ~20 seconds for setup to finish, then click **Continue**. You are now on the **Project Overview** screen (automatically on the free **Spark** plan—you can verify this in the bottom-left corner).

### Step 2: Enable Anonymous Sign-In
Players don't create accounts or passwords—the app silently assigns each phone an anonymous ID so players can refresh their browser without losing their seat.
1. In the left sidebar, click **Build** to expand it, then click **Authentication**.
2. Click **Get started**.
3. You'll land on the **Sign-in method** tab (if not, click **Sign-in method** at the top of the page).
4. Under **Native providers**, click **Anonymous**.
5. Flip the **Enable** switch to ON, then click **Save**.

### Step 3: Create a Cloud Firestore Database
Firestore stores your tournament rooms, player rosters, rounds, and scores in real time.
1. In the left sidebar under **Build**, click **Firestore Database**.
2. Click **Create database**.
3. If asked to choose an edition, select **Standard edition** (the free Spark tier edition) and leave the Database ID as `(default)`.
4. Pick a **Location** close to your players (for example, `nam5 (United States)` or `us-central1`) and click **Next**.
5. Choose **Start in production mode** (we will deploy our own custom `firestore.rules` in Step 6) and click **Create**.

### Step 4: Register a Web App & Copy Your Config
1. Return to **Project Overview** (top item in the left sidebar).
2. Under "Get started by adding Firebase to your app", click the **Web icon `</>`** (a circle with `</>` inside it).
3. Enter an **App nickname** (for example, `Canasta Club Web`). Leave **Also set up Firebase Hosting** unchecked (this repository already includes `firebase.json`). Click **Register app**.
4. Under "Add Firebase SDK", Firebase displays a `firebaseConfig` block like this:
   ```js
   const firebaseConfig = {
     apiKey: "AIzaSy...",
     authDomain: "your-project.firebaseapp.com",
     projectId: "your-project",
     storageBucket: "your-project.firebasestorage.app",
     messagingSenderId: "1234567890",
     appId: "1:1234567890:web:abcdef..."
   };
   ```
   *(If you ever close this screen, you can find it again anytime by clicking the **gear icon ⚙️ → Project settings** in the left sidebar and scrolling down to **Your apps**.)*
5. Click **Continue to console**.

### Step 5: Put Your Config into `.env.local`
1. In the root folder of this repository, copy `.env.example` to a new file named `.env.local` (PowerShell: `Copy-Item .env.example .env.local`).
2. Open `.env.local` and paste the 6 matching values from `firebaseConfig` (without quotes):
   ```env
   VITE_FIREBASE_API_KEY=AIzaSy...
   VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=your-project
   VITE_FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
   VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890
   VITE_FIREBASE_APP_ID=1:1234567890:web:abcdef...
   VITE_USE_FIREBASE_EMULATORS=false
   ```
   *(Note: `.env.local` is already listed in `.gitignore` so it won't be accidentally committed to Git.)*

### Step 6: Build & Deploy from Your Terminal
Open a terminal in this project folder and run these commands one at a time:

1. **Build the app** (this bakes your `.env.local` values into the `dist/` folder):
   ```bash
   npm run build
   ```
2. **Log in to Firebase CLI** (opens your browser so you can approve access with the same Google account):
   ```bash
   npx -y firebase-tools@latest login
   ```
3. **Link this folder to your Firebase project** (use arrow keys to highlight your Project ID, press Enter, and type `default` when asked for an alias):
   ```bash
   npx -y firebase-tools@latest use --add
   ```
4. **Deploy your Firestore security rules and Hosting site**:
   ```bash
   npx -y firebase-tools@latest deploy --only firestore,hosting
   ```

When it finishes, the terminal prints your live **Hosting URL** (e.g., `https://your-project-id.web.app`). Open that URL on any laptop and phone—the top-right badge will now say **Firebase Live** instead of Local Demo!

*(Whenever you make code changes later, just re-run `npm run build` followed by `npx -y firebase-tools@latest deploy --only firestore,hosting`.)*

### Automatic Database & Anonymous User Cleanup (Spark Plan)
- **Tournaments & Player Records (Firestore):** Every tournament carries an `expiresAt` timestamp—**24 hours** after completion (`finished`) or **96 hours** after the last activity for incomplete/abandoned games. Whenever someone opens the app or creates a room, a silent background sweep deletes up to 5 expired tournaments along with all their subcollections (`players`, `rounds`, `tableScores`, and `hostSecrets/schedule`), enforced by Google's server clock (`request.time`) in `firestore.rules`. Hosts can also click **Delete** in the top bar to wipe any test or abandoned tournament immediately.
- **Anonymous Auth Accounts (30-Day Cleanup):** In Firebase Console → **Build → Authentication → Sign-in method → Anonymous**, enable **Automatic clean-up** (you may be prompted for the free Identity Platform upgrade—still free on the Spark plan) so inactive anonymous Auth UIDs are purged automatically after 30 days.

### Local Firebase Emulator Suite (Optional)

Set `VITE_USE_FIREBASE_EMULATORS=true` in `.env.local`, then run:

```bash
npx -y firebase-tools@latest emulators:start
npm run dev
```

---

## Project Structure

- `src/engine/bracketGenerator.ts` — Multi-start 2-opt + joint simulated-annealing bracket generator and randomized Blind Playing Bye allocator.
- `src/engine/bracketWorker.ts` & `src/engine/runBracketGenerator.ts` — Non-blocking Web Worker runner for smartphones.
- `src/engine/scoring.ts` — Canasta score parser, algebraic Margin of Victory evaluator, tie handling, and finalized-rounds-only standings calculator.
- `src/services/firestoreRepository.ts` — Modular Firebase v11 Firestore + Anonymous Auth repository with strict `hostSecrets` isolation.
- `src/services/demoRepository.ts` — Local multi-tab demo repository mirroring the exact Firestore public/secret contract.
- `firestore.rules` & `firebase.json` — Production-hardened Cloud Firestore security rules and Firebase Hosting/Auth/Emulator configuration.
- `src/components/` — Mobile-first Host Lobby, Player Lobby, Active Round, Host TV/Shared Display Dashboard, End-of-Round Reveal, and Final Podium views.
