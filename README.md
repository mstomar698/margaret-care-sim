# Talking with Margaret

A small web prototype where a care trainee **speaks, by voice,** with **Margaret** — a fictional 82-year-old care-home resident with mild memory loss who doesn't want a shower this morning. The trainee has to talk her round *without* rushing or pressuring her, and gets short feedback afterwards on communication, consent and dignity.

Built as a training aid: the point is to practise the human part of care work in a safe place, as many times as you like.

## What it does

- **Voice in, voice out.** You hold the mic and speak; Margaret answers out loud. (Typing works too.)
- **Stays in character and remembers.** Margaret keeps the thread of the conversation — if you give your name or promise the water will be warm, she holds you to it — with the occasional, gentle memory lapse.
- **Reacts to *how* you treat her.** Rush or order her and she gets anxious and digs in; be patient, ask permission and reassure her, and she gradually comes round. She won't agree instantly — you have to earn it.
- **Protects the student.** If *you* seem genuinely distressed, the role-play stops and points you to a trainer — this is a safety rule the simulation never ignores.
- **Ends with feedback.** Finish the session and a "trainer" gives you a few lines on communication, consent and dignity.

## Two engines, always works

| Mode | When | How Margaret answers |
| --- | --- | --- |
| **Live model** | an API key is set | Powered by **Google Gemini (3.5 Flash-Lite)** — or Claude, if an Anthropic key is set instead — for natural, improvised dialogue |
| **Offline** | no key, or the backend isn't reachable | A built-in scripted, stateful stand-in with the same behaviour |

The browser always calls the local backend first; if there's no key or the call fails, it falls back to the offline engine mid-session without breaking anything. The engine in use is shown as a badge in the top corner (Gemini / Claude / Offline).

## Run it

```bash
# 1. (optional, for the live engine) put a key in .env
cp .env.example .env        # then paste your key into GEMINI_API_KEY

# 2. start it — no npm install needed, it has no dependencies
npm start                   # or: node server.js

# 3. open the app
#    http://localhost:5173
```

- **Node 18+** is required (it uses the built-in `fetch`).
- The key is read from `.env` in this folder, or the parent folder, and **never reaches the browser** — the backend makes the model call.
- It prefers `GEMINI_API_KEY`; if a valid Anthropic key (`ANTHROPIC_API_TOKEN`, starting `sk-ant-api…`) is set, that's used instead.
- **No key?** It still runs — just on the offline engine.
- You can also open `public/index.html` directly with no server at all; it runs fully offline in the browser.

**Voice note:** speech recognition needs Chrome (or another Chromium browser) and microphone permission. Speech *output* works in most browsers. Where the mic isn't available, type to Margaret instead.

## How it's built

- **No framework, no build step, no dependencies.** Plain HTML/CSS/JS on the front, a ~150-line Node `http` server on the back.
- `server.js` — serves the static files and two endpoints (`/api/chat`, `/api/feedback`) that call the model (Gemini or Claude) with Margaret's character prompt and a trainer feedback prompt.
- `public/app.js` — the UI, the Web Speech API (recognition + synthesis), conversation memory, and the live-or-offline wiring.
- `public/engine.js` — the offline Margaret: tone scoring, a trust-based state machine, the distress tripwire, and the feedback generator.

See [DESIGN-NOTE.md](DESIGN-NOTE.md) for the design choices, limitations, cost per session and next steps.

## A note on data

Margaret is invented. No real resident or student data is used anywhere, and nothing you say is stored — the conversation lives only in the page until you reload.

## License

[MIT](LICENSE)
