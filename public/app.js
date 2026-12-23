// Front-end for the Margaret practice room.
// - Voice in (SpeechRecognition) and voice out (speechSynthesis).
// - Keeps the whole conversation so Margaret has memory.
// - Talks to the Claude backend when it's available, and falls back to the
//   built-in scripted engine (engine.js) otherwise, so it always works.

(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const transcriptEl = $("transcript");
  const statusEl = $("status-line");
  const badgeEl = $("engine-badge");
  const micBtn = $("mic");
  const micLabel = $("mic-label");
  const textForm = $("text-form");
  const textInput = $("text-input");
  const endBtn = $("end");
  const restartBtn = $("restart");
  const feedbackEl = $("feedback");
  const feedbackBody = $("feedback-body");

  let engineMode = "offline"; // "claude" | "gemini" | "offline" — decided on load
  const isOnline = () => engineMode !== "offline";
  let history = []; // {role:'user'|'assistant', content} — the real transcript
  let offlineSession = MargaretEngine.createSession();
  let busy = false;
  let ended = false;

  // ---------- Transcript rendering ----------
  function clearTranscript() {
    transcriptEl.innerHTML =
      '<p class="empty-note">Say hello to Margaret to begin — hold the mic, or type below.</p>';
  }
  function addBubble(kind, text) {
    const empty = transcriptEl.querySelector(".empty-note");
    if (empty) empty.remove();
    const el = document.createElement("div");
    el.className = "bubble " + kind;
    const who = document.createElement("span");
    who.className = "who";
    who.textContent = kind === "student" ? "You" : kind === "margaret" ? "Margaret" : "Trainer";
    el.appendChild(who);
    el.appendChild(document.createTextNode(text));
    transcriptEl.appendChild(el);
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }

  function setStatus(t) { statusEl.textContent = t || ""; }
  function setBadge() {
    const labels = { claude: "Claude", gemini: "Gemini" };
    if (isOnline()) {
      badgeEl.textContent = labels[engineMode] || "Live";
      badgeEl.classList.remove("offline");
      badgeEl.title = "Margaret is powered by " + (labels[engineMode] || "a live model");
    } else {
      badgeEl.textContent = "Offline mode";
      badgeEl.classList.add("offline");
      badgeEl.title = "No usable API key — using the built-in scripted stand-in";
    }
  }

  // ---------- Voice out ----------
  let preferredVoice = null;
  function pickVoice() {
    const voices = window.speechSynthesis ? speechSynthesis.getVoices() : [];
    if (!voices.length) return;
    preferredVoice =
      voices.find((v) => /en-GB/i.test(v.lang) && /female|woman|Serena|Kate|Martha|Hazel|Fiona/i.test(v.name)) ||
      voices.find((v) => /en-GB/i.test(v.lang)) ||
      voices.find((v) => /^en/i.test(v.lang)) ||
      voices[0];
  }
  if (window.speechSynthesis) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  }
  function speak(text) {
    if (!window.speechSynthesis) return;
    const clean = text.replace(/^\s*\[|\]\s*$/g, "").trim();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(clean);
    if (preferredVoice) u.voice = preferredVoice;
    u.rate = 0.96;
    u.pitch = 1.0;
    speechSynthesis.speak(u);
  }

  // ---------- The turn ----------
  async function sendTurn(raw) {
    const text = (raw || "").trim();
    if (!text || busy || ended) return;
    busy = true;
    setStatus("");
    addBubble("student", text);
    history.push({ role: "user", content: text });

    // Always advance the offline session so a mid-session fallback stays coherent.
    const off = MargaretEngine.respond(offlineSession, text);

    let reply, outOfCharacter;
    if (!isOnline() || off.outOfCharacter) {
      // Offline, or the student-distress tripwire fired (handled identically either way).
      reply = off.reply;
      outOfCharacter = off.outOfCharacter;
    } else {
      setStatus("Margaret is thinking…");
      try {
        const r = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messages: history }),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || data.offline || !data.reply) throw new Error("fallback");
        reply = data.reply;
        outOfCharacter = /^\s*\[/.test(reply);
      } catch (e) {
        engineMode = "offline";
        setBadge();
        setStatus("Switched to offline mode.");
        reply = off.reply;
        outOfCharacter = off.outOfCharacter;
      }
    }

    history.push({ role: "assistant", content: reply });
    addBubble(outOfCharacter ? "system" : "margaret", reply);
    speak(reply);
    setStatus("");
    busy = false;
    if (outOfCharacter) setStatus("The room paused. Speak with your trainer, then start over when you're ready.");
  }

  // ---------- End session / feedback ----------
  async function endSession() {
    if (ended) return;
    if (!history.length) { setStatus("Have a short conversation with Margaret first."); return; }
    ended = true;
    busy = true;
    micBtn.disabled = true;
    endBtn.disabled = true;
    setStatus("Gathering your feedback…");

    let fb;
    if (!isOnline()) {
      fb = MargaretEngine.feedback(offlineSession);
    } else {
      try {
        const r = await fetch("/api/feedback", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ transcript: history }),
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || data.offline || !data.feedback) throw new Error("fallback");
        fb = data.feedback;
      } catch (e) {
        fb = MargaretEngine.feedback(offlineSession);
      }
    }
    renderFeedback(fb);
    setStatus("");
  }

  function renderFeedback(text) {
    feedbackBody.innerHTML = "";
    text.split(/\n{2,}|\n/).filter(Boolean).forEach((para) => {
      const p = document.createElement("p");
      const m = para.match(/^(Communication|Consent|Dignity)\s*:\s*(.*)$/s);
      if (m) {
        const b = document.createElement("strong");
        b.textContent = m[1] + ": ";
        p.appendChild(b);
        p.appendChild(document.createTextNode(m[2]));
      } else {
        p.textContent = para;
      }
      feedbackBody.appendChild(p);
    });
    feedbackEl.hidden = false;
    feedbackEl.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function restart() {
    history = [];
    offlineSession = MargaretEngine.createSession();
    busy = false;
    ended = false;
    micBtn.disabled = !recognitionSupported;
    endBtn.disabled = false;
    feedbackEl.hidden = true;
    feedbackBody.innerHTML = "";
    if (window.speechSynthesis) speechSynthesis.cancel();
    clearTranscript();
    setStatus("");
    textInput.focus();
  }

  // ---------- Voice in ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognitionSupported = !!SR;
  let recognition = null;
  let finalText = "";
  let listening = false;

  if (recognitionSupported) {
    recognition = new SR();
    recognition.lang = "en-GB";
    recognition.interimResults = true;
    recognition.continuous = false;

    recognition.onresult = (ev) => {
      let interim = "";
      finalText = "";
      for (let i = 0; i < ev.results.length; i++) {
        const t = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) finalText += t;
        else interim += t;
      }
      setStatus("“" + (finalText + interim).trim() + "”");
    };
    recognition.onerror = (ev) => {
      listening = false;
      setMicUI(false);
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        setStatus("Microphone blocked — allow mic access, or type instead.");
      } else if (ev.error === "no-speech") {
        setStatus("Didn't catch that — try again, or type.");
      }
    };
    recognition.onend = () => {
      listening = false;
      setMicUI(false);
      const said = finalText.trim();
      finalText = "";
      if (said) sendTurn(said);
    };
  } else {
    micBtn.disabled = true;
    micLabel.textContent = "Mic not supported — type below";
    micBtn.title = "This browser has no speech recognition (try Chrome). You can type instead.";
  }

  function setMicUI(on) {
    micBtn.setAttribute("aria-pressed", on ? "true" : "false");
    micLabel.textContent = on ? "Listening… release to send" : "Hold to speak";
  }
  function startListening() {
    if (!recognitionSupported || listening || busy || ended) return;
    try {
      if (window.speechSynthesis) speechSynthesis.cancel();
      finalText = "";
      recognition.start();
      listening = true;
      setMicUI(true);
      setStatus("Listening…");
    } catch (e) { /* start() throws if already started; ignore */ }
  }
  function stopListening() {
    if (!listening) return;
    try { recognition.stop(); } catch (e) {}
  }

  // Hold-to-talk (mouse / touch / pen), with keyboard support (space/enter while focused).
  micBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); startListening(); });
  micBtn.addEventListener("pointerup", (e) => { e.preventDefault(); stopListening(); });
  micBtn.addEventListener("pointerleave", () => stopListening());
  micBtn.addEventListener("pointercancel", () => stopListening());
  micBtn.addEventListener("keydown", (e) => {
    if ((e.key === " " || e.key === "Enter") && !listening) { e.preventDefault(); startListening(); }
  });
  micBtn.addEventListener("keyup", (e) => {
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); stopListening(); }
  });

  // ---------- Text input ----------
  textForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const t = textInput.value;
    textInput.value = "";
    sendTurn(t);
  });

  endBtn.addEventListener("click", endSession);
  restartBtn.addEventListener("click", restart);

  // ---------- Boot ----------
  async function init() {
    clearTranscript();
    setBadge();
    try {
      const r = await fetch("/api/status");
      if (r.ok) {
        const data = await r.json();
        engineMode = data.engine || "offline";
      }
    } catch (e) {
      engineMode = "offline"; // opened as a static file, or no server
    }
    setBadge();
    if (!recognitionSupported) setStatus("Tip: this browser can't do voice input — type to Margaret instead. Chrome supports the mic.");
  }
  init();
})();
