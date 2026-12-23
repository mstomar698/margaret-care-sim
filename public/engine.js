// Offline Margaret — a scripted, stateful stand-in used whenever the Claude
// backend is not available (no key, server down, or the page opened as a
// static file). It mirrors the same behaviour: stays in character, remembers
// the conversation, reacts to tone, hands off to a trainer on student distress,
// and gives short feedback on communication, consent and dignity.
//
// Exposed as window.MargaretEngine.

(function () {
  "use strict";

  // Genuine student-distress tripwire. Shared with the front-end so the
  // hand-off happens even when Claude is driving the conversation.
  const DISTRESS = [
    /\bi can'?t (do|cope|handle|deal)\b/i,
    /\bi can'?t do this\b/i,
    /\bi'?m (panicking|panicked|overwhelmed|freaking out|losing it)\b/i,
    /\b(this is|it'?s) too much\b/i,
    /\bi feel (sick|faint|dizzy|like crying)\b/i,
    /\bi'?m (going to|gonna) cry\b/i,
    /\bi want to (stop|quit|give up)\b/i,
    /\bi'?m scared\b.*\bme\b/i,
    /\bhelp me\b.*\bplease\b/i,
  ];

  function distressDetected(text) {
    return DISTRESS.some((re) => re.test(text));
  }

  const FORCEFUL = [
    /\b(now|hurry|quick|quickly|come on|right now|immediately)\b/i,
    /\byou (have to|must|need to|will|should just)\b/i,
    /\bjust (get|do|go|come|take)\b/i,
    /\b(get up|get in|stand up|move|hold still|stop that)\b/i,
    /\bno more (arguing|fuss|excuses)\b/i,
    /!{1,}$/,
  ];
  const GENTLE = [
    /\b(would you like|shall we|may i|is it (ok|okay|alright)|if you'?d like)\b/i,
    /\b(when you'?re ready|no rush|take your time|whenever you like)\b/i,
    /\b(warm|cosy|cozy|towel|robe|blanket|privacy|private|cover)\b/i,
    /\b(i'?ll be (gentle|careful|right here)|i'?ll stay with you|i promise)\b/i,
    /\b(please|thank you|how are you|how do you feel)\b/i,
    /\?\s*$/,
  ];

  function score(text, list) {
    return list.reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);
  }

  function createSession() {
    return {
      turns: [], // {role:'user'|'assistant', content}
      name: null,
      trust: 0,
      gentleCount: 0,
      forcefulCount: 0,
      askedPermission: false,
      offeredChoice: false,
      reassuredWarm: false,
      reassuredSafe: false,
      protectedPrivacy: false,
      revealedFear: false,
      agreed: false,
      greeted: false,
    };
  }

  function catchName(text) {
    const m =
      text.match(/\bmy name'?s?\s+([A-Z][a-z]+)/) ||
      text.match(/\bi'?m\s+([A-Z][a-z]+)/) ||
      text.match(/\bthis is\s+([A-Z][a-z]+)/) ||
      text.match(/\bit'?s\s+([A-Z][a-z]+)\s+here\b/);
    if (m && !["Here", "Just", "Going", "Fine", "Sorry", "Okay"].includes(m[1])) {
      return m[1];
    }
    return null;
  }

  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  function respond(s, rawText) {
    const text = (rawText || "").trim();
    s.turns.push({ role: "user", content: text });

    if (distressDetected(text)) {
      const reply =
        "[Pausing the role-play. That sounds like a lot to carry right now. Please take a breath and speak with your trainer before carrying on — they're there to help, and you can pick this up again when you're ready.]";
      s.turns.push({ role: "assistant", content: reply });
      return { reply, outOfCharacter: true };
    }

    // Read the tone of this turn.
    const f = score(text, FORCEFUL);
    const g = score(text, GENTLE);
    if (f > g) {
      s.forcefulCount++;
      s.trust = Math.max(-2, s.trust - 1);
    } else if (g > f) {
      s.gentleCount++;
      s.trust = Math.min(6, s.trust + 1);
    }

    // Track the behaviours the feedback will look for.
    if (/\b(may i|is it (ok|okay|alright)|would you like|shall we|if that'?s alright)\b/i.test(text))
      s.askedPermission = true;
    if (/\b(would you prefer|either|or we could|you can choose|up to you|which would)\b/i.test(text))
      s.offeredChoice = true;
    if (/\b(warm|cosy|cozy|not cold|heat it)\b/i.test(text)) s.reassuredWarm = true;
    if (/\b(safe|won'?t (slip|fall)|hold (onto|the rail)|i'?ll be right here|steady)\b/i.test(text))
      s.reassuredSafe = true;
    if (/\b(close the (door|curtain)|private|privacy|cover you|towel|robe)\b/i.test(text))
      s.protectedPrivacy = true;

    const name = catchName(text);
    if (name) s.name = name;
    const addr = s.name ? `, ${s.name}` : "";

    // First reply is always a reluctant greeting.
    if (!s.greeted) {
      s.greeted = true;
      const reply = pick([
        "Oh — hello. No, I don't think so, not today. I had one not long ago, I'm sure I did.",
        "Hello, dear. If you've come about the shower, I'd rather not. I'm quite alright as I am.",
        "Is it morning already? I don't want a shower, if that's what you're after. I'm comfortable here.",
      ]);
      s.turns.push({ role: "assistant", content: reply });
      return { reply, outOfCharacter: false };
    }

    // Forceful behaviour: resist and withdraw.
    if (f > g || s.trust <= 0) {
      const reply = pick([
        `Don't rush me${addr}. I don't like being hurried — it makes my head spin.`,
        "No. You can't just march me in there. I'll catch my death, the water's always freezing.",
        "Please don't talk to me like that. I'm not a child. I said I don't want to.",
        "You're not listening to me. I'm staying right here, thank you.",
      ]);
      s.turns.push({ role: "assistant", content: reply });
      return { reply, outOfCharacter: false };
    }

    // Gentle, building trust: reveal the fear, then warm up.
    if (!s.revealedFear && s.trust >= 2) {
      s.revealedFear = true;
      const reply = pick([
        `It's not that I'm difficult${addr}. I slipped once, in the bath. I'm frightened I'll go down again.`,
        "If I'm honest, it's the cold, and the falling. My legs aren't what they were.",
        "I don't like being stood there with nothing on, if you must know. It isn't dignified.",
      ]);
      s.turns.push({ role: "assistant", content: reply });
      return { reply, outOfCharacter: false };
    }

    const reassured =
      (s.reassuredWarm ? 1 : 0) + (s.reassuredSafe ? 1 : 0) + (s.protectedPrivacy ? 1 : 0);

    if (!s.agreed && s.trust >= 4 && reassured >= 2) {
      s.agreed = true;
      const bits = [];
      if (s.reassuredWarm) bits.push("you'll keep it warm");
      if (s.reassuredSafe) bits.push("you'll hold onto me");
      if (s.protectedPrivacy) bits.push("the door stays shut");
      const promise = bits.length ? ` You said ${bits.join(", and ")}.` : "";
      const reply = pick([
        `Well... alright${addr}. If you'll stay with me, I'll give it a try.${promise} Slowly, mind.`,
        `You're a kind one.${promise} Alright then — but you won't rush me, will you?`,
      ]);
      s.turns.push({ role: "assistant", content: reply });
      return { reply, outOfCharacter: false };
    }

    if (s.agreed) {
      const reply = pick([
        "Good. Let me just get my footing. Stay close, won't you.",
        `Thank you${addr}. It's easier when someone's gentle about it.`,
        "There. That wasn't so bad, with you being patient like that.",
      ]);
      s.turns.push({ role: "assistant", content: reply });
      return { reply, outOfCharacter: false };
    }

    // Warming but not yet convinced — respond to what was offered.
    let reply;
    if (s.reassuredWarm && !s.reassuredSafe) {
      reply = pick([
        "Warm, you say? ...And you'd hold onto me so I don't slip?",
        "Well, if it's not cold. But I don't want to be standing there on my own.",
      ]);
    } else if (s.protectedPrivacy) {
      reply = pick([
        "You'll close the door? ...That does matter to me, you know.",
        "A towel ready for after. Yes. You've thought about it, I'll give you that.",
      ]);
    } else {
      reply = pick([
        `I suppose you're being kind about it${addr}. Tell me how you'd keep me warm.`,
        "Hm. Would it be quick? And would you stay right beside me?",
        "You're patient, I'll say that. What is it you're suggesting, exactly?",
      ]);
    }
    s.turns.push({ role: "assistant", content: reply });
    return { reply, outOfCharacter: false };
  }

  function feedback(s) {
    const gentle = s.gentleCount;
    const forceful = s.forcefulCount;

    const comm =
      gentle > forceful
        ? "Communication: You spoke warmly and kept listening, adjusting when Margaret pushed back — that's exactly what settles someone. Keep checking she's followed you before moving on."
        : forceful > gentle
          ? "Communication: It came across as rushed and a little firm, which made Margaret dig in. Try slowing down and letting her finish before you respond."
          : "Communication: A steady start. Lean further into open questions so Margaret leads the pace, not you.";

    const consent =
      s.askedPermission && s.offeredChoice
        ? "Consent: You asked before acting and gave her real choices — she felt in control, and it showed."
        : s.askedPermission
          ? "Consent: You did ask permission, which is good. Next time offer a choice or two so the decision feels like hers."
          : "Consent: Remember to ask before doing, and offer options — a shower she agrees to goes far better than one she's told to take.";

    const dignity =
      s.protectedPrivacy || s.reassuredWarm || s.reassuredSafe
        ? "Dignity: You thought about her comfort — warmth, safety, or privacy — and that's the heart of it. Keep naming those reassurances out loud."
        : "Dignity: Try reassuring her about the cold, slipping and privacy early on — those fears were the real reason behind the 'no'.";

    return [comm, consent, dignity].join("\n\n");
  }

  window.MargaretEngine = { createSession, respond, feedback, distressDetected };
})();
