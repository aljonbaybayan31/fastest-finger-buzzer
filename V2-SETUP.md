# Fastest Finger 2.0 — preview and deployment
The `v2-quiz` branch adds Quiz Game mode while preserving Classic Buzzer. Do not merge into main until the preview has been verified. Existing Classic tables are not modified.

## 1. Add the Supabase schema (one-time, non-destructive)
1. Open the existing Supabase project and its SQL Editor.
2. Open `supabase-v2.sql` in this branch; copy the entire script. Run it once. It creates the private V2 tables, the restricted RPC function, a private media bucket, and a revision-only Realtime table. It does not remove any Classic rooms or scores.
3. Check that execution succeeds. This migration has been applied to the existing Supabase project. A rollback-only smoke test verified the live database game-state operations, ten-player cap, score idempotency, and player question privacy; existing Classic rooms and players were preserved.

## 2. Add Vercel environment variables for Preview first
Keep the existing `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` variables. Add:
- `SUPABASE_SERVICE_ROLE_KEY` — the project's **server-only** secret key (or legacy service_role key) from the Supabase API Keys settings. Never paste this key into GitHub or chat, never put it in a VITE_ variable, and never use it in client-side code.
- `FF_ADMIN_PIN` — choose a private 6–12 digit PIN (prefer 8+ digits, not a birthday or predictable sequence). Do not commit the PIN.

Add both to Preview; choose Secret (or Sensitive, depending on the dashboard) where available. After adding variables, redeploy the V2 preview. Production variables can be added only when you are ready to release. Vercel's normal Git integration should create previews for this branch if previews are enabled; check its Deployments list. The API returns a configuration error until these settings are provided.

## 3. Test the preview with an actual room
1. Manage questionnaires → PIN → create a reusable text question and image question; add answer content, time and points; save. Confirm the set can be opened/edited after a refresh.
2. Host → Quiz Game → choose questionnaire → ordered/randomized → create. Invite players via room link. Join from phones/different browser profiles. Test ten players; verify the 11th is refused.
3. Open TV Display; click Enable sound or Full screen on the audience window to satisfy browser audio playback rules. For HDMI select Extend via Windows+P and move the window to the TV; use operating-system audio routing to select speakers.
4. Start. Verify countdown is idle until the first buzz; all other buzzers lock. Let the countdown expire: both Correct and Steal should remain usable.
5. Steal: previous answering player is locked out; others can buzz and the timer restarts at the full configured duration. Correct: answer replaces question and points are awarded once. Test manual Reveal Answer and Skip confirmations.
6. Proceed to next question and confirm eligibility resets. Refresh a player's browser: that session's score should be restored. Finish and verify ranks/ties/podium.
7. Check Classic Buzzer through the home game-mode selector, including the existing photo cropping and crown fix.
8. Test simultaneous phones on the actual network, sound on the chosen display, and laptop/TV layout with ten players. Local database tests are not a distributed network load test.

## Design and security
- Separate role-based views; no physical TV detection. Room sessions use private random capability tokens stored in the browser. The audience link carries its own read-only token in the URL fragment. Do not share host browser sessions or display links with unauthorized people.
- All privileged database operations go through Vercel's `/api/quiz` handler. V2 has private tables; the frontend anon key can only read non-sensitive room revision signals. The server authorizes each operation. Room-row locking and unique awards prevent duplicate acceptance/scoring; client timers use server timestamps. Polling is a fallback when Realtime is unavailable.
- Media is stored in a private Supabase Storage bucket; the API signs URLs for authorized question/answer content and player photos. Uploads are resized client-side to at most 1800px (profile photo 512px) and compressed JPEG to keep bandwidth low, preserving aspect ratio. Stored assets are immutable; old assets remain to preserve ongoing room snapshots. There is not yet a media cleanup tool.
- Any visitor may host a quiz from the library, as requested. A host can preview that quiz's answer, so anyone who intentionally creates their own host room can inspect the answers; a player or audience session cannot retrieve unrevealed answers for its current room. This is designed for friendly group games, not high-stakes competitions. Room codes and quiz titles are discoverable via publicly readable revision/catalog metadata. Admin PIN login is limited to six failed attempts per minute globally.
- Audio uses original synthesized effects, not downloaded music. The host may select TV (with host fallback when Realtime presence indicates no audio-ready display), host, both, or mute. Browsers require a click to unlock audio. If multiple TV windows are enabled or presence is unavailable, explicitly choose a single audio source to avoid overlapping sounds.
- Entries are tied to the browser's stored session. Clearing browser storage or joining from another browser creates a new player and cannot recover the prior identity. There is no automated room expiry, cleanup, or player removal yet.
- Legacy Classic mode retains its existing permissive database policies for compatibility. V2 does not rely on those policies. Hardening Classic should be a separate migration and regression test.

## Local developer tests
`npm install` then `npm test` runs the V2 migration and game-state checks using PGlite (local Postgres/WASM, simulated Supabase roles/storage schema). `npm run build` validates the Vite bundle. For browser smoke tests install Playwright Chromium or set CHROMIUM_PATH to a local Chromium executable, then run `npm run test:browser`. That smoke test uses a local API stub backed by the SQL engine, not real Supabase/Vercel networking.

## Release
Verify the preview and configure Production environment variables before merging the PR. Do not put the service role or PIN in version control. V1 can be restored by rolling back Vercel to its previous production deployment; the additive V2 tables can remain without affecting V1.
