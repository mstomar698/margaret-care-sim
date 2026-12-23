# Design note — Talking with Margaret

A one-page account of the choices behind the prototype, what it can't yet do, what a session costs, and where I'd take it next.

## What I was solving for

Care trainees need to practise the *human* part of personal care — reading someone's mood, asking rather than telling, protecting their dignity — but they can only practise on real residents, where mistakes have real cost. The prototype is a safe place to get it wrong and try again. So the design is built around one idea: **Margaret has to be earned, not commanded.** If the tool let you order her into the shower, it would teach the opposite of the lesson.

## Design choices

- **Voice-first, because the skill is spoken.** Input and output both use the browser's Web Speech API — no recording leaves the machine, and there's nothing to install. Typing is kept as a fallback for browsers without a mic.
- **Behaviour, not a script tree.** With a key set, Margaret is driven by a live model (Google **Gemini 2.5 Flash** by default, or Claude if an Anthropic key is supplied) through a character prompt that defines her fear of slipping, the cold, and being exposed — and tells her to resist when rushed and soften when respected. This makes her improvise instead of matching keywords, which is what makes practice feel real.
- **A real fallback, so a demo never dies.** The same behaviour is re-implemented as an offline, stateful engine (`engine.js`): a trust score that rises with gentle language and falls with forceful language, a few conversational beats, and the same memory and feedback. The browser uses Claude when it can and the offline engine when it can't — even mid-session.
- **Memory with honest lapses.** The whole conversation is sent each turn, so Margaret stays consistent; the character prompt also asks for the occasional gentle forgetting, which is truer to mild memory loss than perfect recall.
- **The student's safety is a hard rule.** If the *trainee* sounds genuinely distressed, the role-play stops and points them to a trainer. This runs as a front-end tripwire **and** as a prompt rule, so it fires even if the model would have missed it.
- **Dignity baked into the feedback.** Ending a session returns short feedback on exactly the three things that matter here — communication, consent, dignity — naming one thing done well and one to try next, with no score to game.
- **Chose a fast flash-class model** (Gemini 2.5 Flash) for latency — voice needs a quick reply — and cost, with thinking turned off so replies come back promptly; the warmth comes from the prompt, not a bigger model.

## Limitations

- Speech recognition is Chromium-only; Safari/Firefox users must type. Synthetic voices vary by device, so Margaret's voice isn't consistent across machines.
- Memory lives only in the page — reload and the session is gone (deliberate for privacy, but there's no history to review later).
- The offline engine is believable for a few minutes but is clearly scripted next to the Claude version; it's a safety net, not the main event.
- Tone detection (offline) is keyword-based and can misread sarcasm or unusual phrasing. The distress tripwire is deliberately cautious and may pause on a strong but not-actually-distressed turn.
- No accounts, no analytics, no trainer dashboard — it's a single practice room, not a platform.

## Cost per session

Using Gemini 2.5 Flash ($0.30 per million input tokens, $2.50 per million output). A typical 5-minute session is about ten exchanges plus the feedback — roughly 11k input and 1.4k output tokens once the growing transcript is counted.

- **Typical session: well under one US cent** (~$0.007, roughly ₹0.5–₹0.6).
- **A long, busy session** (double the turns): around **one to two US cents** (~$0.015).

So even at a few thousand practice sessions a month, model cost is in the low tens of dollars. On Claude Haiku 5.5 instead ($0.10 / $0.50 per million) it's about a third of that; the offline engine, of course, is free.

## Next steps

1. **Scenario library** — more residents and situations (medication, mealtimes, a resident who is upset) from the same engine, chosen at the start.
2. **Trainer view** — opt-in saved transcripts and feedback so a tutor can review progress and spot patterns across a cohort.
3. **Server-side speech** — a Whisper-style recogniser and a consistent neural voice, so it works the same in every browser and Margaret always sounds like Margaret.
4. **Richer, rubric-based feedback** — score against a published care framework, with quotes from the transcript as evidence.
5. **Accessibility pass + small-group pilot** — test with real trainees and tutors, measure whether it changes how they handle the real thing, and tune Margaret from what we learn.
