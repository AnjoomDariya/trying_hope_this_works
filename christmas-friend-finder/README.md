# Christmas Friend Finder 🎄

A globally accessible, festive Secret Santa / Christmas Friend Finder web application built for **Vercel** serverless hosting with a persistent **Neon PostgreSQL** cloud database.

Participants from different devices and locations all share the same public URL and cloud database—your laptop does not need to stay running.

## Features

- **Festive Login Page (`/`):** Validates registered participants against the Neon PostgreSQL database, rejects unregistered names, and blocks anyone who has already drawn from participating again.
- **Anonymous Spinning Wheel (`/wheel`):**
  - Renders festive red, green, gold, and cream wedges with a top pointer, smooth easing animation, and optional chime/tick sounds.
  - Real remaining participant names are **never** sent to the frontend; only blurred anonymous mask labels appear while spinning.
  - Temporarily excludes only the logged-in participant without ever deleting them from the database.
- **Atomic PostgreSQL Assignment Logic:**
  - Uses PostgreSQL transactions with row-level `ORDER BY participant_id ASC FOR UPDATE` locks so simultaneous spins from different devices worldwide can never select the same friend or deadlock.
  - Enforces `UNIQUE (giver_id)`, `UNIQUE (receiver_id)`, case-insensitive unique participant names, and `CHECK (giver_id <> receiver_id)` at the database level.
  - Prevents final-participant self-assignment deadlocks.
- **Private Result Reveal (`/result`) & Dedicated Completion Screen (`/completed`):**
  - Reveals `"🎄 Your Christmas Friend is... [NAME]! 🎁"` and `"Make their Christmas special!"` with gift animation and confetti.
  - Clicking **"Done & Pass the Device"** permanently locks the current device session onto `/completed` (`"Your turn is complete! 🎄 Please pass the device to the organizer."`) with no login link, input field, spin button, or receiver name.
  - Protected by backend session + DB verification, `no-store` cache headers, `history` back-button traps, and `pageshow` bfcache guards.
- **Organizer Panel (`/organizer`):**
  - Protected by `ORGANIZER_PIN` (never shown to participants and never exposes who drew whom).
  - Includes **Reset Device for Next Participant** (`POST /api/organizer/reset-device`), which clears only the current device session and re-locks the organizer panel **without deleting or modifying any completed assignments**.
  - Also supports adding/removing participants (before draws begin) and full event reset.

## Database Schema (Neon PostgreSQL)

Defined in `schema.sql` (also auto-initialized on first serverless request with a PostgreSQL advisory lock):

- **`Participants`**: `participant_id`, `participant_name` (unique, plus case-insensitive unique index), `has_drawn`, `is_available`, `created_at`
- **`Friend_Assignments`**: `assignment_id`, `giver_id` (unique), `receiver_id` (unique), `assigned_at`, with `CHECK (giver_id <> receiver_id)`
- **`Available_Participants` (view)**: `SELECT participant_id, participant_name FROM Participants WHERE is_available = TRUE`

## Vercel + Neon PostgreSQL Deployment

### 1. Create a Neon PostgreSQL Database
1. Sign in at [neon.tech](https://neon.tech) and create a free project.
2. Copy the **Pooled connection string** (`postgresql://...`).
   - Optionally run `schema.sql` in the Neon SQL Editor (the app also initializes the schema and seeds the registered participants automatically on the first request if the `Participants` table is empty).

### 2. Push This Project to GitHub
Create a new GitHub repository and push this entire project folder to it (make sure `.env` and `.secret_key` are **not** committed — they are listed in `.gitignore`).

### 3. Deploy on Vercel
1. Go to [vercel.com](https://vercel.com) → **Add New…** → **Project**.
2. Import your GitHub repository. Vercel automatically detects `vercel.json` and `api/index.py` (Python serverless runtime).
3. Under **Settings → Environment Variables**, add:
   - `DATABASE_URL` = your Neon **pooled** PostgreSQL connection string (`postgresql://...?sslmode=require`)
   - `FLASK_SECRET_KEY` = a long random secret string
   - `ORGANIZER_PIN` = your private organizer passcode
4. Click **Deploy**.
5. Share your generated public Vercel URL (`https://<your-project>.vercel.app`) with participants. It works globally across laptops, Android, and iOS devices even when your laptop is switched off.

### Health Check
Visit `https://<your-project>.vercel.app/health` — it returns `{"database":"connected","ok":true}` when connected to Neon PostgreSQL.

## Local Testing (Optional)

Set `DATABASE_URL`, `FLASK_SECRET_KEY`, and `ORGANIZER_PIN` in `.env` (pointing to your Neon PostgreSQL database), install dependencies, and run:

```powershell
pip install -r requirements.txt
python app.py
```

Run the test suite against your configured PostgreSQL database (note: tests reset the participant table, so only run against a staging/test database):

```powershell
python -m unittest discover -s tests -v
```
