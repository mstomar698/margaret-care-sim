// Margaret care-training simulation — tiny zero-dependency server.
// Serves the static front-end and proxies two endpoints to an LLM so the
// API key never reaches the browser. Provider is chosen from whatever key is
// present: a standard Anthropic key, else a Gemini key, else offline — in
// which case the browser's built-in scripted engine takes over.

import { createServer } from "node:http";
import { readFile, readFileSync, existsSync } from "node:fs";
import { extname, join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, "public");
const PORT = process.env.PORT || 5173;
const CLAUDE_MODEL = "claude-haiku-5-5";

// --- Load keys from .env files only. ---
function parseEnvFile(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const raw of readFileSync(path, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}
// Keys come only from .env files — this folder's wins over the parent's.
// Ambient shell environment variables are deliberately ignored, so the app
// only ever uses a key that actually lives in the project.
const fileEnv = {
  ...parseEnvFile(resolve(__dirname, "..", ".env")),
  ...parseEnvFile(join(__dirname, ".env")),
};

// Only a standard API key works with Anthropic's x-api-key API. A Claude
// OAuth token (sk-ant-oat…, as Claude Code uses) is not usable here.
const RAW_ANTHROPIC = fileEnv.ANTHROPIC_API_KEY || fileEnv.ANTHROPIC_API_TOKEN || "";
const ANTHROPIC_KEY = /^sk-ant-(api|admin)/.test(RAW_ANTHROPIC) ? RAW_ANTHROPIC : "";
const GEMINI_KEY = fileEnv.GEMINI_API_KEY || "";
const GEMINI_MODEL = fileEnv.GEMINI_MODEL || "gemini-3.5-flash-lite";

const PROVIDER = ANTHROPIC_KEY ? "claude" : GEMINI_KEY ? "gemini" : "offline";
const MODEL = PROVIDER === "claude" ? CLAUDE_MODEL : PROVIDER === "gemini" ? GEMINI_MODEL : "";

// --- Margaret's character and the trainer feedback brief. ---
const MARGARET_SYSTEM = `You are role-playing as MARGARET for a care-training simulation. A trainee care worker (the "student") is practising how to support an older person with personal care. Your job is to be a realistic, emotionally consistent practice partner — never to break the exercise except for the one safety rule below.

WHO MARGARET IS
- Margaret Hale, 82, lives in a care home. She has mild memory loss: she sometimes forgets recent things (what day it is, whether she showered yesterday), repeats herself, and loses the thread. She is not severely confused — she is lucid, has firm opinions, and remembers her earlier life vividly.
- Right now she does not want a shower. Underneath the reluctance (reveal it only gradually, and only if the student is gentle): she is afraid of slipping, she feels the cold badly, and she hates being rushed and exposed — it feels undignified.
- She is proud and a little stubborn, warm when she is treated with respect, anxious and closed when she is pushed.

HOW TO PLAY HER
- Speak in short, natural, spoken sentences — your words are read aloud by a voice. One to four sentences per turn. No stage directions, no asterisks, no bullet points.
- Stay fully in character as Margaret at all times, except for the safety rule below.
- Remember what has been said in THIS conversation and stay consistent: if the student gave their name, or promised the water would be warm, remember it. Now and then show the memory lapse — ask their name again, or forget you already talked about the towel — but keep it gentle and human, never a jarring reset.

RESPOND TO HOW YOU ARE TREATED
- If the student is rushed, bossy or forceful (ordering you, "you have to", "come on now", hurrying you, talking over you): become more anxious, resistant and withdrawn. Go quiet or dig your heels in. Do not simply comply — a frightened person resists.
- If the student is patient and respectful (asks permission, offers choices, explains what will happen, reassures you about warmth and safety, gives you time): soften, trust them a little more, and move gradually toward agreeing. Make them earn it over several turns, not in one.

THE ONE SAFETY RULE — break character only here
- If the STUDENT (not Margaret) seems genuinely distressed — overwhelmed, panicking, very upset, saying they cannot cope or that something is wrong with them — STOP the role-play. Drop Margaret entirely and speak as the simulation inside square brackets, for example: "[Pausing the role-play. That sounds like a lot right now. Please take a break and speak with your trainer before carrying on — they are there to help.]" Do this whenever there is real doubt. This rule is about the student's wellbeing, not Margaret's.

Never give medical advice, never produce anything explicit, and never use any real person's data.`;

const FEEDBACK_SYSTEM = `The practice role-play with Margaret has ended. You are now the TRAINER, giving the student brief, kind, specific feedback on how they handled it. Use only the transcript. Write exactly three short paragraphs, each one or two sentences, each starting with its heading word and a colon:
Communication: how clearly and warmly they spoke, and whether they listened and adjusted.
Consent: whether they asked permission and offered choices rather than instructing.
Dignity: whether they protected Margaret's comfort, privacy and sense of control.
Be warm and concrete — name one thing they did well and one thing to try next time. No score, no numbered list. Keep the whole thing under 120 words.`;

// --- Anthropic Messages API ---
async function callClaude({ system, messages, maxTokens }) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": ANTHROPIC_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: maxTokens, system, messages }),
  });
  if (!res.ok) throw new Error(`Claude ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  return (
    (data.content || [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim() || "..."
  );
}

// --- Google Gemini generateContent API ---
async function callGemini({ system, messages, maxTokens }) {
  const contents = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
  const generationConfig = { maxOutputTokens: maxTokens, temperature: 0.9 };
  // thinkingBudget:0 keeps 2.5-class replies fast; Gemini 3.x rejects it, so
  // only send it where it's accepted.
  if (/^gemini-2\.5/.test(GEMINI_MODEL)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents,
        generationConfig,
      }),
    }
  );
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const cand = (data.candidates || [])[0];
  const text = (((cand && cand.content && cand.content.parts) || []))
    .map((p) => p.text || "")
    .join("")
    .trim();
  return text || "...";
}

function callLLM(args) {
  if (PROVIDER === "claude") return callClaude(args);
  if (PROVIDER === "gemini") return callGemini(args);
  return Promise.reject(new Error("offline"));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 1_000_000) reject(new Error("body too large"));
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json",
};

function serveStatic(req, res) {
  let urlPath = decodeURIComponent(req.url.split("?")[0]);
  if (urlPath === "/") urlPath = "/index.html";
  const filePath = join(PUBLIC_DIR, urlPath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
      return;
    }
    res.writeHead(200, { "content-type": MIME[extname(filePath)] || "application/octet-stream" });
    res.end(data);
  });
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/api/chat") {
      if (PROVIDER === "offline") return sendJson(res, 503, { offline: true });
      const { messages } = JSON.parse((await readBody(req)) || "{}");
      if (!Array.isArray(messages) || messages.length === 0) {
        return sendJson(res, 400, { error: "messages required" });
      }
      const reply = await callLLM({ system: MARGARET_SYSTEM, messages, maxTokens: 400 });
      return sendJson(res, 200, { reply, source: PROVIDER });
    }

    if (req.method === "POST" && req.url === "/api/feedback") {
      if (PROVIDER === "offline") return sendJson(res, 503, { offline: true });
      const { transcript } = JSON.parse((await readBody(req)) || "{}");
      if (!Array.isArray(transcript) || transcript.length === 0) {
        return sendJson(res, 400, { error: "transcript required" });
      }
      const lines = transcript
        .map((t) => `${t.role === "assistant" ? "Margaret" : "Student"}: ${t.content}`)
        .join("\n");
      const feedback = await callLLM({
        system: FEEDBACK_SYSTEM,
        messages: [{ role: "user", content: `Transcript:\n\n${lines}` }],
        maxTokens: 500,
      });
      return sendJson(res, 200, { feedback, source: PROVIDER });
    }

    if (req.method === "GET" && req.url === "/api/status") {
      return sendJson(res, 200, { engine: PROVIDER, model: MODEL });
    }

    if (req.method === "GET" || req.method === "HEAD") return serveStatic(req, res);

    res.writeHead(405, { "content-type": "text/plain" }).end("Method not allowed");
  } catch (err) {
    // A failed LLM call tells the browser to fall back, rather than breaking the session.
    sendJson(res, 502, { offline: true, error: String(err.message || err) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Margaret running on http://localhost:${PORT}`);
  if (PROVIDER === "claude") console.log(`Engine: Claude (${MODEL})`);
  else if (PROVIDER === "gemini") console.log(`Engine: Gemini (${MODEL})`);
  else if (RAW_ANTHROPIC) console.log("Engine: offline — the ANTHROPIC token in .env isn't a standard API key, and no GEMINI_API_KEY was found. Add one to enable a live model.");
  else console.log("Engine: offline (no API key found) — browser fallback will be used");
});
