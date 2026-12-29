# Senpai Study Lounge: free AI lessons and voices

Your game can use AI to turn uploaded slides into lessons, and give the girls a live voice. Both run through a small Cloudflare Worker (a tiny server) that holds your free Gemini key, so nobody can copy it from the game. It costs $0: no Claude, no card, no billing.

The game files are already in this repo. You only need to set up the Worker.

## What you need

- A free Cloudflare account: https://dash.cloudflare.com/sign-up
- A free Gemini API key: https://aistudio.google.com (sign in with Google, click "Get API key"). No card needed.
- Node.js (includes npm): https://nodejs.org
- This repo downloaded to your computer

## Part 1: put the Worker online

Open a terminal in this repo's `worker` folder (the one with `worker.js` and `wrangler.toml`).

1. Log in to Cloudflare (a browser window opens; approve it):
   ```
   npx wrangler login
   ```
2. Create the storage for the daily limits:
   ```
   npx wrangler kv namespace create LIMITS
   ```
   It prints a block with an `id = "..."`. Copy that id.
3. Open `wrangler.toml` in a text editor, replace `PASTE_KV_NAMESPACE_ID_HERE` with that id, and save.
4. Save your Gemini key. Paste it when asked (it won't show on screen):
   ```
   npx wrangler secret put GEMINI_API_KEY
   ```
5. Deploy:
   ```
   npx wrangler deploy
   ```
   Copy the Worker URL it prints, like `https://senpai-study-ai.<your-subdomain>.workers.dev`.
6. Open `<your Worker URL>/health` in a browser. You should see `"model":"gemini-3.5-flash-lite"` and `"configured":true`.

## Part 2: point the game at the Worker

1. Open `js/core.js` and find:
   ```js
   const WORKER_URL = '';
   ```
2. Paste your Worker URL between the quotes:
   ```js
   const WORKER_URL = 'https://senpai-study-ai.<your-subdomain>.workers.dev';
   ```
3. Commit and push `js/core.js`. GitHub Pages updates a minute or two later.
4. Open the game and upload some slides or notes. You should get a real lesson, and lines without a recording should be spoken.

If `WORKER_URL` is left empty, the game plays like it does without AI.

To try it on your computer first: run `npx wrangler dev` in `worker/` (serves `http://localhost:8787`), and in the repo folder run `python -m http.server 8000`, then open `http://localhost:8000`.

## Settings (in `worker/wrangler.toml`, under `[vars]`)

| Setting | Default | What it does |
| --- | --- | --- |
| `MODEL` | `gemini-3.5-flash-lite` | The free Gemini model that writes lessons. `gemini-3.8-flash` is smarter but slower and may have a smaller free limit. |
| `EFFORT` | `low` | How much the AI thinks before answering: minimal, low, medium, or high. If lessons come out weak, try `medium`. |
| `DAILY_LIMIT` | 30 | AI requests per player per day. One lesson uses several requests. |
| `DAILY_IP_LIMIT` | 150 | AI requests per IP address per day. |
| `TTS_MODEL` | `gemini-3.8-flash-lite-tts` | The Gemini voice model. |
| `TTS_DAILY_LIMIT` | 400 | Spoken sentences per player per day. |
| `TTS_DAILY_IP_LIMIT` | 2000 | Spoken sentences per IP address per day. |

After changing a setting, run `npx wrangler deploy` again from `worker/`.

Voices: Aoi uses Aoede (breezy), Rin uses Kore (firm), Momo uses Leda (youthful). To change one, edit `TTS_VOICES` in `worker/worker.js` and redeploy. Recorded clips still play for fixed lines. If the voice fails, the line just stays text.

## Free-tier catches

- Google doesn't publish the free daily limits. Check yours in AI Studio (rate limits / usage page). When the free quota runs out, lessons pause and the girls go quiet until it resets. The game still shows its text and offline fallback.
- Daily quotas reset at midnight Pacific time (3 AM Eastern).
- On the free tier, Google may use what is sent (slide images, notes, lesson text, spoken lines) to improve its products.
- Don't turn on billing for the Gemini project if you want to stay at $0.
