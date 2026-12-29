# Senpai Study Lounge: AI lessons on GitHub Pages

This adds a small Cloudflare Worker between your game and Claude. The game sends the student's topic, notes, or slide text and slide images to the Worker. The Worker adds your secret Claude API key and asks **Claude Haiku 5.5** (`claude-haiku-5-5`), the cheapest Claude model right now, for the lesson. The answer comes back to the game in the same form `ai()` already expects.

Why a Worker: if the API key were in the game's code, anyone could copy it and spend your money. The Worker keeps it on Cloudflare's side. It also limits each player to 30 AI requests a day (and each IP address to 150), and rejects oversized requests.

Nothing here has been deployed. You do the steps below yourself.

## What you need

- A free Cloudflare account: https://dash.cloudflare.com/sign-up
- A Claude Console account with some API credit: https://platform.claude.com (the API is prepaid, so buy a small amount of credit on the Billing page)
- Node.js (which includes npm): https://nodejs.org
- A copy of your game repo on your computer

## Files

| File | Where it goes |
| --- | --- |
| `worker/worker.js` | new folder on your computer, e.g. `senpai-worker/` (not inside the game repo, so it isn't published) |
| `worker/wrangler.toml` | same folder as `worker.js` |
| `game/js/core.js` | replaces `js/core.js` in the game repo |
| `game/js/teach.js` | replaces `js/teach.js` in the game repo |
| `game/js/vox.js` | replaces `js/vox.js` in the game repo (lets lines with no clip use the live voice) |
| `game/js/tts.js` | new file, goes in `js/` in the game repo |
| `game/index.html` | replaces `index.html` in the game repo (adds one line that loads `js/tts.js`) |
| `senpai-worker.patch` | same changes as the two files above, as a diff you can apply with `git apply senpai-worker.patch` |

## Part 1: set a spending limit on Claude

1. In the Claude Console, open the **Billing** page and buy a small amount of credit, for example $5. If you don't turn on auto-reload, the API simply stops when the credit runs out, which is itself a spending cap.
2. Look for spend limits on the Console's **Limits** page (or in the workspace settings). Anthropic lets an organization set a monthly spend limit, and lets you set lower limits for a workspace. Set a low monthly limit you're comfortable with.
3. Make the API key inside a separate workspace just for this game if you can, so its limit only covers the game.

Menu names in the Console can change. If you can't find these, search the Console help for "spend limits".

## Part 2: deploy the Worker

Open a terminal in the folder that holds `worker.js` and `wrangler.toml`.

1. Log in to Cloudflare (a browser window opens; approve it):
   ```
   npx wrangler login
   ```
2. Create the storage for the daily limits:
   ```
   npx wrangler kv namespace create LIMITS
   ```
   It prints a block with an `id = "..."`. Copy that id.
3. Open `wrangler.toml` in a text editor and replace `PASTE_KV_NAMESPACE_ID_HERE` with that id. Save.
4. Save your Claude API key as a secret. Paste the key when it asks (it won't show on screen):
   ```
   npx wrangler secret put ANTHROPIC_API_KEY
   ```
5. Deploy:
   ```
   npx wrangler deploy
   ```
   It prints your Worker URL, like `https://senpai-study-ai.<your-subdomain>.workers.dev`. Copy it.
6. Check it's alive by opening `<your Worker URL>/health` in a browser. You should see `{"ok":true,"model":"claude-haiku-5-5"}`.

To test locally before deploying, run `npx wrangler dev`. It serves the Worker at `http://localhost:8787`, which the game accepts as a Worker URL, and localhost is allowed through.

## Part 3: point the game at the Worker

1. In the game repo, open `js/core.js` and find this line (just above `async function ai(`):
   ```js
   const WORKER_URL = '';
   ```
2. Paste your Worker URL between the quotes:
   ```js
   const WORKER_URL = 'https://senpai-study-ai.<your-subdomain>.workers.dev';
   ```
3. Test locally: in the repo folder run `python -m http.server 8000`, open `http://localhost:8000`, and upload a short set of slides or notes. You should get a real lesson with parts and a quiz, and chat should answer.
4. Commit and push to GitHub as usual:
   ```
   git add js/core.js js/teach.js js/vox.js js/tts.js index.html
   git commit -m "Use Cloudflare Worker for AI lessons and voices"
   git push
   ```
   GitHub Pages updates a minute or two later.

If `WORKER_URL` is left empty, the game behaves exactly as it does today.

## Settings you can change (in `wrangler.toml`, under `[vars]`)

| Setting | Default | What it does |
| --- | --- | --- |
| `DAILY_LIMIT` | 30 | AI requests per player per day. One lesson uses several requests (planning, each part, each quiz, slide batches of 4), so 30 is roughly a few lessons. |
| `DAILY_IP_LIMIT` | 150 | AI requests per IP address per day. This catches someone who clears their browser to get a new player ID. Keep it higher than `DAILY_LIMIT`, because a school or dorm can share one IP. |
| `ALLOWED_ORIGINS` | https://ovrannestudio.github.io | Sites allowed to call the Worker. localhost is always allowed for testing. |
| `MODEL` | claude-haiku-5-5 | The Claude model. |
| `EFFORT` | low | low, medium, or high. Higher can give better lessons but costs more and is slower. |
| `MAX_TOKENS` | 8000 | Most output tokens per request. |

After changing a setting, run `npx wrangler deploy` again. Daily counts reset at midnight UTC (7 PM Eastern during standard time, 8 PM during daylight time).

## Limits of this setup

- The origin check and player ID stop casual abuse, not a determined person who fakes them. The IP limit, the input size caps, and your Claude spending limit are the real protection for your bill.
- Cloudflare KV is eventually consistent, so a quick burst of parallel requests can go a little over the daily cap.
- Haiku 5.5 is the cheapest model, not the smartest. If lessons or quizzes come out weak, try `EFFORT = "medium"` first.

## Voices: Gemini text-to-speech (free tier)

The same Worker can also give the girls a live voice for lines that have no recording, like lessons made from uploaded slides and chat replies. The game sends each sentence to `<your Worker URL>/tts`, the Worker asks Google's Gemini TTS with your free Gemini key, and sends the audio back. Recorded clips still play for fixed lines. If the voice fails or hits a limit, the line just stays text-only, like now.

1. Get a free Gemini API key at https://aistudio.google.com (sign in with a Google account, then "Get API key"). No card needed.
2. In the Worker folder, save it as a secret. Paste the key when it asks:
   ```
   npx wrangler secret put GEMINI_API_KEY
   ```
3. Redeploy:
   ```
   npx wrangler deploy
   ```
4. Make sure the game files above are in the repo, including the new `js/tts.js` and the updated `index.html`, and that `WORKER_URL` in `js/core.js` is set. Then push.

Check: open `<your Worker URL>/health`. It should show tts configured true, with model `gemini-3.8-flash-lite-tts`.

Voices: Aoi uses Aoede (breezy), Rin uses Kore (firm), Momo uses Leda (youthful). To change one, edit `TTS_VOICES` near the top of the TTS section in `worker.js` and redeploy.

| Setting | Default | What it does |
| --- | --- | --- |
| `TTS_MODEL` | `gemini-3.8-flash-lite-tts` | The Gemini voice model. `gemini-3.8-flash-tts` sounds a bit richer but is slower. |
| `TTS_DAILY_LIMIT` | 400 | Spoken sentences per player per day. Separate from the AI lesson limit. |
| `TTS_DAILY_IP_LIMIT` | 2000 | Spoken sentences per IP address per day. |

The game saves each sentence's audio in the player's browser, so replaying a line doesn't use the quota again.

Free-tier caveats:
- Google doesn't publish the free daily limits. Check yours in AI Studio (the rate limits / usage page). When the free quota runs out, the girls go quiet until it resets.
- Daily quotas reset at midnight Pacific time (3 AM Eastern).
- On the free tier, Google may use what is sent (the spoken text) to improve its products.
- If the game outgrows the free tier, the `/tts` route can be switched to Kokoro hosted on DeepInfra later (paid per character, very cheap).
