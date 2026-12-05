# PragatiX Buzzer

Real-time, mobile-first quiz buzzer system with isolated multi-venue competitions, atomic server-side timing, and live host monitor.

## File Structure

- `server.ts` — Express REST API, Vite dev middleware / production static server, and HTTP/WebSocket server entry point
- `server/db.ts` — SQLite schema (`hosts`, `host_sessions`, `groups`, `teams`, `team_sessions`, `round_buzzes`, `round_history`), unique 4-digit PIN generator, and sample data (`Group 1` with `Team 1`–`Team 4`)
- `server/auth.ts` — `scrypt` password hashing, timing-safe verification, host session management, CSRF origin checks, and team session tokens
- `server/buzzerEngine.ts` — WebSocket engine (`ws`), nanosecond monotonic `process.hrtime.bigint()` atomic first-press-wins evaluation, group room isolation, and presence tracking
- `src/types.ts` — Shared TypeScript interfaces for client and server
- `src/App.tsx` — Entry router between Splash Screen, Team Join/Buzzer flow, and Private Host Portal
- `src/components/SplashScreen.tsx` — PragatiX splash screen shown on site open
- `src/components/BrandLogo.tsx` — PragatiX emblem logo component
- `src/components/TeamLoginView.tsx` — Mobile-first group selector & 4-digit PIN login
- `src/components/TeamBuzzerView.tsx` — Full-screen thumb-friendly BUZZ button with live status, double-press lock, sound, vibration, and auto-reconnect
- `src/components/HostAuthView.tsx` — First-run "Create host account" setup & subsequent private Host Sign In
- `src/components/HostDashboard.tsx` — Multi-group dashboard, team & PIN management, live monitor, full-screen first-buzz highlight, round history log, and password settings
- `src/utils/wsClient.ts` — Auto-reconnecting WebSocket client with exponential backoff & wake recovery
- `src/utils/sound.ts` — Synthesized Web Audio API chimes/buzzes & vibration helpers

## Running Locally (Testing Across Multiple Phones on Wi-Fi)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the development server:
   ```bash
   npm run dev
   ```
3. On your laptop, open `http://localhost:3000`.
   - Go to **Host Login** and create your host username & password (first launch only).
   - Select **Group 1** to view the auto-generated 4-digit PINs for **Team 1** through **Team 4**.
4. Find your laptop's local IP address (e.g., `192.168.1.42` via `ipconfig` on Windows or `ifconfig` / `ip a` on macOS/Linux).
5. On each team phone (connected to the same Wi-Fi network), open `http://<YOUR_LOCAL_IP>:3000`, pick **Group 1**, and enter a team's 4-digit PIN.

## Free Cloud Deployment (For Anywhere Multi-Phone Access)

Because PragatiX Buzzer uses a persistent WebSocket server and SQLite database on port `3000` (or `process.env.PORT`), deploy it as a **Node.js Web Service** (avoid serverless platforms like Vercel static functions that cannot hold long-lived WebSocket connections).

### Option A: Render.com (Free Tier)
1. Push this repository to GitHub.
2. In Render, click **New + -> Web Service** and connect your GitHub repository.
3. Configure:
   - **Runtime**: `Node`
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `NODE_ENV=production npm start`
   - **Environment Variables**: `NODE_ENV=production`
4. (Optional for persistence across Render free-tier restarts): attach a Render Persistent Disk mounted at `/app/data` or set `DATABASE_PATH` to your mounted disk path.
5. Open your Render `https://...onrender.com` URL on your host laptop and on all participant phones!

### Option B: Railway / Fly.io
1. Connect the repo or run `fly launch`.
2. Set build command `npm install && npm run build` and start command `NODE_ENV=production npm start`.
3. Mount a volume at `/data` and set `DATABASE_PATH=/data/pragatix-buzzer.db` so groups, teams, and host credentials persist across deploys.
