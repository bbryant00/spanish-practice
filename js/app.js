/* Spanish Practice — offline, on-device. No network calls after load. */
(function () {
  "use strict";

  const STORE_KEY = "spanishPractice.v1";
  const app = document.getElementById("app");

  // ---------- progress ----------
  const defaultState = () => ({
    name: "",
    completed: {},
    missed: {},
    learned: {},
    practiceCount: 0,
    reviewCount: 0,
    slowDefault: false,
    voiceURI: "",
  });

  let state = load();

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return defaultState();
      return Object.assign(defaultState(), JSON.parse(raw));
    } catch (e) {
      return defaultState();
    }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) {}
  }

  function completedCount() {
    return Object.keys(state.completed).length;
  }
  function nextLessonId() {
    for (const l of LESSONS) if (!state.completed[l.id]) return l.id;
    return LESSONS.length;
  }
  function immersion() {
    const n = completedCount();
    if (n >= 14) return 2;
    if (n >= 6) return 1;
    return 0;
  }
  function displayName() {
    return (state.name || "").trim();
  }
  function fill(s) {
    if (!s) return "";
    const n = displayName();
    return s.replace(/\{name\}/g, n || "___");
  }

  // phrase bank
  const BANK = [];
  LESSONS.forEach((lesson) => {
    lesson.phrases.forEach((p, i) => {
      const id = "L" + lesson.id + "-" + i;
      p.id = id;
      p.lesson = lesson.id;
      BANK.push(p);
    });
  });
  function phraseById(id) { return BANK.find((p) => p.id === id); }

  function markMiss(p) {
    if (!p) return;
    const m = state.missed[p.id] || { misses: 0 };
    m.misses += 1;
    m.at = Date.now();
    state.missed[p.id] = m;
    save();
  }
  function markHit(p) {
    if (!p) return;
    state.learned[p.id] = true;
    if (state.missed[p.id]) {
      state.missed[p.id].misses -= 1;
      if (state.missed[p.id].misses <= 0) delete state.missed[p.id];
    }
    save();
  }
  function missedList() {
    return Object.keys(state.missed)
      .map((id) => phraseById(id))
      .filter(Boolean)
      .sort((a, b) => (state.missed[b.id].misses - state.missed[a.id].misses));
  }

  // ---------- matching ----------
  const NUMS = {
    "0": "cero", "1": "uno", "2": "dos", "3": "tres", "4": "cuatro", "5": "cinco",
    "6": "seis", "7": "siete", "8": "ocho", "9": "nueve", "10": "diez",
    "11": "once", "12": "doce", "13": "trece", "14": "catorce", "15": "quince",
    "16": "dieciseis", "20": "veinte", "25": "veinticinco", "30": "treinta",
    "40": "cuarenta", "50": "cincuenta", "100": "cien", "1000": "mil",
  };

  function norm(s) {
    let t = String(s || "").toLowerCase();
    t = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    t = t.replace(/[¿?¡!.,;:"'“”‘’()]/g, " ");
    t = t.replace(/\b\d+\b/g, (d) => NUMS[d] || d);
    t = t.replace(/[^a-z0-9ñ\s]/g, " ");
    t = t.replace(/\s+/g, " ").trim();
    // common recognition slips
    t = t.replace(/\bcomo esta usted\b/g, "como esta");
    return t;
  }

  function lev(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = new Array(n + 1);
    let cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      const tmp = prev; prev = cur; cur = tmp;
    }
    return prev[n];
  }

  function ratio(a, b) {
    if (!a && !b) return 1;
    const d = lev(a, b);
    return 1 - d / Math.max(a.length, b.length, 1);
  }

  function tokenScore(a, b) {
    const ta = a.split(" ").filter(Boolean);
    const tb = b.split(" ").filter(Boolean);
    if (!ta.length || !tb.length) return 0;
    let hit = 0;
    const used = new Set();
    for (const x of ta) {
      let best = -1, bi = -1;
      tb.forEach((y, i) => {
        if (used.has(i)) return;
        const r = ratio(x, y);
        if (r > best) { best = r; bi = i; }
      });
      if (best >= 0.75) { hit++; used.add(bi); }
    }
    return hit / Math.max(ta.length, tb.length);
  }

  function similar(user, target) {
    const a = norm(user);
    const b = norm(target);
    if (!a || !b) return false;
    if (a === b) return true;
    // name phrases
    if (b.includes("me llamo") || b.startsWith("soy ") || b.includes("mi nombre es")) {
      if (/^(me llamo|mi nombre es|soy)\b/.test(a) && a.split(" ").length >= 2) {
        if (b.includes("compania")) return a.includes("compania") || a.includes("agua");
        return true;
      }
    }
    const r = ratio(a, b);
    const short = Math.max(a.length, b.length) <= 5;
    if (r >= (short ? 0.8 : 0.74)) return true;
    if (tokenScore(a, b) >= 0.75) return true;
    // user said the target inside a longer sentence
    if (b.length >= 4 && a.includes(b)) return true;
    // user said most of the target
    if (a.length >= 6 && b.includes(a) && a.length / b.length >= 0.7) return true;
    return false;
  }

  function expandTargets(es, alts) {
    const out = [];
    const base = fill(es);
    out.push(base);
    (alts || []).forEach((x) => out.push(fill(x)));
    // if phrase has name placeholder, also accept without the name
    if (String(es).includes("{name}")) {
      out.push(base.replace(displayName() || "...", "").trim());
      out.push("me llamo");
    }
    return out;
  }

  function matchesAny(user, targets) {
    return targets.some((t) => similar(user, t));
  }

  // ---------- speech out ----------
  let voices = [];
  let audioUnlocked = false;

  function refreshVoices() {
    if (!window.speechSynthesis) return;
    voices = speechSynthesis.getVoices() || [];
  }
  if (window.speechSynthesis) {
    refreshVoices();
    speechSynthesis.onvoiceschanged = refreshVoices;
    setTimeout(refreshVoices, 300);
    setTimeout(refreshVoices, 1200);
  }

  function rankVoice(v) {
    const l = (v.lang || "").toLowerCase().replace("_", "-");
    const n = (v.name || "").toLowerCase();
    if (state.voiceURI && v.voiceURI === state.voiceURI) return -1;
    if (l === "es-mx") return 0;
    if (l === "es-us" || l === "es-419") return 1;
    if (/mexic|méxico|paulina|juan/.test(n)) return 2;
    if (/^es-(co|ar|cl|pe|ve|gt|cr|hn|sv|ni|pa|bo|ec|uy|py|do|pr|cu)/.test(l)) return 3;
    if (l.startsWith("es") && !l.startsWith("es-es")) return 4;
    if (l.startsWith("es")) return 5;
    return 9;
  }

  function pickVoice() {
    refreshVoices();
    const es = voices.filter((v) => /^es/i.test(v.lang || "") || /spanish|español/i.test(v.name || ""));
    es.sort((a, b) => rankVoice(a) - rankVoice(b));
    return es[0] || null;
  }

  function unlockAudio() {
    if (!window.speechSynthesis || audioUnlocked) return;
    try {
      const u = new SpeechSynthesisUtterance(" ");
      u.volume = 0;
      u.lang = "es-MX";
      speechSynthesis.speak(u);
      audioUnlocked = true;
    } catch (e) {}
  }
  document.addEventListener("touchend", unlockAudio, { passive: true });
  document.addEventListener("click", unlockAudio);

  function speak(text, slow) {
    if (!window.speechSynthesis || !text) return;
    const clean = fill(text).replace(/\.\.\./g, "");
    try { speechSynthesis.cancel(); } catch (e) {}
    const u = new SpeechSynthesisUtterance(clean);
    const v = pickVoice();
    if (v) u.voice = v;
    u.lang = (v && v.lang) || "es-MX";
    u.rate = slow ? 0.62 : 0.92;
    u.pitch = 1;
    // iOS sometimes drops the first utterance right after cancel
    setTimeout(() => {
      try { speechSynthesis.speak(u); } catch (e) {}
    }, 40);
  }

  // ---------- speech in ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let activeRec = null;

  function recognitionAvailable() {
    return !!SR;
  }

  function listenOnce(onResult, onEnd) {
    if (!SR) { onEnd("unsupported"); return; }
    try { if (activeRec) activeRec.stop(); } catch (e) {}
    try { speechSynthesis.cancel(); } catch (e) {}
    const rec = new SR();
    activeRec = rec;
    rec.lang = "es-MX";
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 5;
    let got = false;
    rec.onresult = (ev) => {
      got = true;
      const alts = [];
      const res = ev.results && ev.results[0];
      if (res) {
        for (let i = 0; i < res.length; i++) alts.push(res[i].transcript);
      }
      onResult(alts);
    };
    rec.onerror = (ev) => {
      onEnd(ev.error || "error");
    };
    rec.onend = () => {
      activeRec = null;
      if (!got) onEnd("empty");
      else onEnd(null);
    };
    try {
      rec.start();
    } catch (e) {
      onEnd("start-failed");
    }
  }

  // ---------- ui helpers ----------
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function showEnglish() {
    return immersion() < 2;
  }

  let view = { name: "home" };

  function setView(v) {
    view = v;
    render();
    window.scrollTo(0, 0);
  }

  function topbar(title, back) {
    return '<div class="topbar">' +
      (back ? '<button class="iconbtn" data-act="back" aria-label="Back">‹</button>' : '<button class="iconbtn" data-act="home" aria-label="Home">⌂</button>') +
      "<h1>" + esc(title) + "</h1>" +
      '<button class="iconbtn" data-act="settings" aria-label="Settings">⚙</button>' +
      "</div>";
  }

  function render() {
    const name = view.name;
    if (name === "home") app.innerHTML = homeScreen();
    else if (name === "lessons") app.innerHTML = lessonsScreen();
    else if (name === "lesson") app.innerHTML = lessonScreen();
    else if (name === "practice") app.innerHTML = practiceScreen();
    else if (name === "talk") app.innerHTML = talkScreen();
    else if (name === "review") app.innerHTML = reviewScreen();
    else if (name === "settings") app.innerHTML = settingsScreen();
    else app.innerHTML = homeScreen();
    bind();
    if (view.name === "lesson" || view.name === "talk") {
      const chat = app.querySelector(".chat");
      if (chat && chat.lastElementChild) chat.lastElementChild.scrollIntoView({ block: "center" });
    }
  }

  // ---------- screens ----------
  function homeScreen() {
    const done = completedCount();
    const next = nextLessonId();
    const lesson = LESSONS.find((l) => l.id === next) || LESSONS[LESSONS.length - 1];
    const hello = displayName() ? "Hola, " + esc(displayName()) : "Hola";
    const miss = missedList().length;
    const pct = Math.round((done / LESSONS.length) * 100);
    return topbar("Spanish Practice", false) +
      '<div class="screen">' +
      '<section class="hero">' +
      '<p class="hello">' + hello + "</p>" +
      '<p class="sub">' + (immersion() >= 1 ? "Practiquemos español." : "Let's practice Spanish for work and around town.") + "</p>" +
      '<div class="progressline"><span style="width:' + pct + '%"></span></div>' +
      '<div class="meta"><span>' + done + " of " + LESSONS.length + " lessons</span><span>" + miss + " to review</span></div>" +
      "</section>" +
      '<div class="grid">' +
      '<button class="tile primary" data-act="continue"><div class="emoji">▶</div><div><strong>' +
      (done >= LESSONS.length ? "Practice again" : (done ? "Continue lesson " + lesson.id : "Start lesson 1")) +
      "</strong><span>" + esc(lesson.title) + " · about 15–20 min</span></div></button>" +
      '<button class="tile" data-act="lessons"><div class="emoji">📚</div><div><strong>Lessons</strong><span>' + LESSONS.length + " lessons, work and around town</span></div></button>" +
      '<button class="tile" data-act="practice"><div class="emoji">💬</div><div><strong>Free practice</strong><span>Talk back and forth</span></div></button>' +
      '<button class="tile" data-act="review"><div class="emoji">🔁</div><div><strong>Review</strong><span>' + (miss ? miss + " phrases to bring back" : "Phrases you missed come back here") + "</span></div></button>" +
      "</div>" +
      '<div class="card install" style="margin-top:14px">' +
      "<h3>Add to your Home Screen</h3>" +
      "<p class=\"muted\" style=\"margin:0\">Open this page in Safari, tap the Share button, then tap <strong>Add to Home Screen</strong>. It works offline after the first visit, and practice stays on your phone.</p>" +
      "</div>" +
      '<p class="footer-note">Mexican and Latin American Spanish · no account · no internet needed after install</p>' +
      "</div>";
  }

  function lessonsScreen() {
    const next = nextLessonId();
    const items = LESSONS.map((l) => {
      const done = !!state.completed[l.id];
      const locked = l.id > next && !done;
      const tagClass = l.topic === "Work" ? "work" : l.topic === "Town" ? "town" : "";
      return '<button class="lesson ' + (done ? "done " : "") + (locked ? "locked" : "") + '" data-act="open-lesson" data-id="' + l.id + '">' +
        '<div class="num">' + (done ? "✓" : l.id) + "</div>" +
        '<div class="body"><strong>' + esc(l.icon + " " + l.title) + "</strong>" +
        '<span class="tag ' + tagClass + '">' + esc(l.topic) + "</span>" +
        '<span class="small muted">' + l.phrases.length + " phrases</span></div></button>";
    }).join("");
    return topbar("Lessons", true) + '<div class="screen">' + items + "</div>";
  }

  // lesson session
  let session = null;

  function startLesson(id) {
    const lesson = LESSONS.find((l) => l.id === id);
    if (!lesson) return;
    const review = missedList().filter((p) => p.lesson < id).slice(0, 3);
    session = {
      kind: "lesson",
      lesson,
      review,
      phase: "intro", // intro, review, teach, convo, done
      index: 0,
      reviewIndex: 0,
      attempts: 0,
      feedback: null,
      heard: "",
      showHint: false,
      choices: false,
      nodeId: lesson.convo.start,
      history: [],
      score: { ok: 0, miss: 0 },
      revealed: false,
      spoke: false,
    };
    setView({ name: "lesson" });
  }

  function lessonScreen() {
    const s = session;
    if (!s) return homeScreen();
    const l = s.lesson;
    if (s.phase === "intro") {
      return topbar("Lesson " + l.id, true) +
        '<div class="screen"><div class="card">' +
        '<div class="pill">' + esc(l.topic) + " · 15–20 min</div>" +
        "<h2>" + esc(l.icon + " " + l.title) + "</h2>" +
        "<p>" + esc(l.goal) + "</p>" +
        (s.review.length ? '<p class="muted">First, a quick review of ' + s.review.length + " phrase" + (s.review.length > 1 ? "s" : "") + " you missed.</p>" : "") +
        '<div class="stack"><button class="btn" data-act="lesson-begin">Start</button></div>' +
        "</div></div>";
    }
    if (s.phase === "review") return phrasePracticeScreen(s.review[s.reviewIndex], "Review", s.reviewIndex, s.review.length, true);
    if (s.phase === "teach") return phrasePracticeScreen(l.phrases[s.index], "Lesson " + l.id, s.index, l.phrases.length, false);
    if (s.phase === "convo") return conversationScreen(l.convo, "Lesson " + l.id);
    if (s.phase === "done") {
      return topbar("Lesson " + l.id, true) +
        '<div class="screen"><div class="card">' +
        "<h2>¡Muy bien!</h2>" +
        "<p>You finished <strong>" + esc(l.title) + "</strong>.</p>" +
        "<p class=\"muted\">Good answers: " + s.score.ok + ". Misses: " + s.score.miss + ".</p>" +
        '<div class="stack">' +
        (l.id < LESSONS.length ? '<button class="btn" data-act="next-lesson">Next lesson</button>' : "") +
        '<button class="btn secondary" data-act="practice">Free practice</button>' +
        '<button class="btn ghost" data-act="home">Home</button>' +
        "</div></div></div>";
    }
    return "";
  }

  function phrasePracticeScreen(p, label, index, total, isReview) {
    const s = session;
    const enHidden = !showEnglish() && !s.revealed;
    let dots = "";
    for (let i = 0; i < total; i++) dots += "<i class=\"" + (i <= index ? "on" : "") + "\"></i>";
    return topbar(label, true) +
      '<div class="screen">' +
      '<div class="steps">' + dots + "</div>" +
      '<div class="card">' +
      (isReview ? '<div class="pill">From an earlier lesson</div>' : '<div class="pill">Listen and repeat</div>') +
      '<p class="phrase-es">' + esc(fill(p.es)) + "</p>" +
      (enHidden ? '<button class="reveal" data-act="reveal">Show English</button>' : '<p class="phrase-en">' + esc(fill(p.en)) + "</p>") +
      '<p class="pron">' + esc(fill(p.pron)) + "<small>Say the CAPS syllable a little stronger.</small></p>" +
      '<div class="row" style="margin-top:14px">' +
      '<button class="btn secondary" data-act="listen" data-text="' + esc(fill(p.es)) + '">🔊 Listen</button>' +
      '<button class="btn secondary" data-act="slow" data-text="' + esc(fill(p.es)) + '">🐢 Slow</button>' +
      "</div></div>" +
      answerPanel(p, "repeat") +
      feedbackHtml() +
      "</div>";
  }

  function feedbackHtml() {
    const f = session && session.feedback;
    if (!f) return "";
    return '<div class="feedback ' + f.kind + '">' + f.html + "</div>";
  }

  function answerPanel(target, mode) {
    const s = session;
    const mic = recognitionAvailable();
    let html = '<div class="card">';
    html += '<p class="muted small" style="margin-top:0">' + (mode === "repeat" ? "Your turn. Say it, type it, or use the mic on your keyboard." : "Answer in Spanish.") + "</p>";
    if (mic) {
      html += '<button class="btn mic' + (s.listening ? " listening" : "") + '" data-act="mic">' + (s.listening ? "Listening…" : "🎤 Speak") + "</button>";
    } else {
      html += '<div class="note small">Speaking into the app isn’t available in this browser. Type your answer, or tap the microphone on the iPhone keyboard to dictate.</div>';
    }
    html += '<div class="answerbox"><input id="typed" type="text" enterkeyhint="done" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type or dictate here" value="' + esc(s.heard || "") + '"><button class="btn" data-act="check">Check</button></div>';
    html += '<div class="row" style="margin-top:10px">';
    html += '<button class="btn ghost" data-act="hint">Hint</button>';
    if (mode === "convo") html += '<button class="btn ghost" data-act="choices">Tap an answer</button>';
    else html += '<button class="btn ghost" data-act="said">I said it</button>';
    html += "</div>";
    if (s.showHint && target) {
      html += '<div class="hintbox"><strong>' + esc(fill(target.es)) + "</strong><div class=\"muted\">" + esc(fill(target.pron || "")) + "</div></div>";
    }
    if (s.choices && s.choiceList) {
      html += '<div class="choices">' + s.choiceList.map((c, i) => '<button class="choice" data-act="pick" data-i="' + i + '">' + esc(fill(c.es)) + "</button>").join("") + "</div>";
    }
    if (s.canContinue) {
      html += '<div class="stack"><button class="btn good" data-act="continue-step">Continue</button></div>';
    }
    html += "</div>";
    return html;
  }

  function conversationScreen(convo, label) {
    const s = session;
    const node = convo.nodes[s.nodeId];
    const hist = s.history.map((h) => {
      const en = showEnglish() || s.revealed ? '<div class="en">' + esc(fill(h.en || "")) + "</div>" : "";
      return '<div class="bubble ' + h.who + '"><div class="who">' + esc(h.who === "them" ? convo.partner : "You") + '</div><div class="es">' + esc(fill(h.es)) + "</div>" + en + "</div>";
    }).join("");

    let body = '<div class="chat">' + hist + "</div>";
    if (!node || (node.who === "them" && node.next === null && s.history.length && s.finishedTalk)) {
      body += '<div class="stack"><button class="btn" data-act="finish-convo">Finish</button></div>';
    } else if (node && node.who === "you" && !s.canContinue) {
      const cue = immersion() >= 2 && !s.revealed ? "Contesta en español." : node.cue;
      body += '<div class="card"><p style="margin:0 0 4px"><strong>' + esc(cue) + "</strong></p>";
      if (immersion() >= 2 && !s.revealed) body += '<button class="reveal" data-act="reveal">Show English</button>';
      body += "</div>";
      const hintTarget = hintForNode(node);
      body += answerPanel(hintTarget, "convo");
      body += '<div class="row" style="margin-top:10px"><button class="btn secondary" data-act="replay">🔊 Replay</button><button class="btn secondary" data-act="replay-slow">🐢 Slow replay</button></div>';
    } else if (s.canContinue) {
      body += feedbackHtml();
      body += '<div class="stack"><button class="btn good" data-act="continue-step">Continue</button></div>';
      return topbar(label, true) + '<div class="screen">' + body + "</div>";
    } else if (node && node.who === "them") {
      body += '<div class="stack"><button class="btn" data-act="advance-them">Continue</button></div>';
    }
    if (!(s.canContinue)) body += feedbackHtml();
    return topbar(label, true) + '<div class="screen">' + body + "</div>";
  }

  function hintForNode(node) {
    const a = node.answers[0];
    return { es: a.es, en: "", pron: findPron(a.es) };
  }
  function findPron(es) {
    const n = norm(fill(es));
    const hit = BANK.find((p) => norm(fill(p.es)) === n);
    return hit ? hit.pron : "";
  }
  function findPhraseFor(es) {
    const n = norm(fill(es));
    return BANK.find((p) => norm(fill(p.es)) === n) || null;
  }

  function currentConvo() {
    if (session && session.kind === "practice") return session.convo;
    if (session && session.lesson) return session.lesson.convo;
    return null;
  }

  function lineOf(node) {
    if (node.lines && node.lines.length) {
      const pick = node.lines[Math.floor(Math.random() * node.lines.length)];
      return pick;
    }
    return { es: node.es, en: node.en };
  }

  function enterNode(id, speakIt) {
    const convo = currentConvo();
    const s = session;
    s.nodeId = id;
    s.feedback = null;
    s.showHint = false;
    s.choices = false;
    s.heard = "";
    s.attempts = 0;
    s.canContinue = false;
    s.revealed = false;
    const node = convo.nodes[id];
    if (!node) return;
    if (node.who === "them") {
      const line = lineOf(node);
      s.lastThem = line;
      s.history.push({ who: "them", es: line.es, en: line.en });
      if (node.next === null) s.finishedTalk = true;
      if (speakIt) speak(line.es, false);
      if (node.next) {
        // auto move to the user's turn after showing their line
        const nxt = convo.nodes[node.next];
        if (nxt && nxt.who === "you") s.nodeId = node.next;
        else if (nxt && nxt.who === "them") {
          // chain? leave continue
        }
      }
    }
  }

  function practiceScreen() {
    const done = completedCount();
    const cards = SCENARIOS.map((sc) => {
      const open = done + 1 >= sc.minLesson || done >= LESSONS.length;
      const tagClass = sc.topic === "Work" ? "work" : sc.topic === "Town" ? "town" : "";
      return '<button class="lesson ' + (open ? "" : "locked") + '" data-act="start-practice" data-id="' + esc(sc.id) + '">' +
        '<div class="num">' + sc.icon + "</div>" +
        '<div class="body"><strong>' + esc(sc.title) + "</strong>" +
        '<span class="tag ' + tagClass + '">' + esc(sc.topic) + "</span>" +
        (open ? '<span class="small muted">Talk it through</span>' : '<span class="small muted">Best after lesson ' + sc.minLesson + "</span>") +
        "</div></button>";
    }).join("");
    return topbar(immersion() ? "Práctica" : "Free practice", true) +
      '<div class="screen"><p class="muted">The app plays the other person. Answer out loud, type, or tap an answer. Scenarios change a little each time.</p>' +
      '<button class="btn" data-act="surprise" style="margin-bottom:12px">Surprise me</button>' +
      cards + "</div>";
  }

  function startPractice(id) {
    const sc = SCENARIOS.find((x) => x.id === id) || SCENARIOS[0];
    session = {
      kind: "practice",
      convo: sc,
      scenario: sc,
      phase: "convo",
      history: [],
      feedback: null,
      attempts: 0,
      score: { ok: 0, miss: 0 },
      nodeId: sc.start,
      finishedTalk: false,
    };
    setView({ name: "talk" });
    enterNode(sc.start, true);
    render();
  }

  function talkScreen() {
    const s = session;
    if (!s) return practiceScreen();
    if (s.phase === "done") {
      return topbar("Free practice", true) +
        '<div class="screen"><div class="card"><h2>¡Bien hecho!</h2><p>You finished <strong>' + esc(s.scenario.title) + "</strong>.</p>" +
        '<div class="stack"><button class="btn" data-act="start-practice" data-id="' + esc(s.scenario.id) + '">Try it again</button>' +
        '<button class="btn secondary" data-act="practice">Other conversations</button>' +
        '<button class="btn ghost" data-act="home">Home</button></div></div></div>';
    }
    return conversationScreen(s.convo, s.scenario.title);
  }

  let reviewSession = null;
  function reviewScreen() {
    const list = missedList();
    if (!reviewSession || reviewSession.done) {
      if (!list.length) {
        return topbar("Review", true) + '<div class="screen"><div class="card"><h2>Nothing waiting</h2><p class="muted">When you miss a phrase, it shows up here and in later lessons.</p><button class="btn" data-act="home">Home</button></div></div>';
      }
      return topbar("Review", true) + '<div class="screen"><div class="card"><h2>' + list.length + " phrase" + (list.length > 1 ? "s" : "") + " to review</h2><p class=\"muted\">Listen, then say each one.</p><button class=\"btn\" data-act=\"review-begin\">Start review</button></div>" +
        list.slice(0, 12).map((p) => '<div class="card"><strong>' + esc(fill(p.es)) + '</strong><div class="muted">' + esc(fill(p.en)) + "</div></div>").join("") +
        "</div>";
    }
    const p = reviewSession.items[reviewSession.index];
    if (!p) {
      return topbar("Review", true) + '<div class="screen"><div class="card"><h2>Review done</h2><button class="btn" data-act="home">Home</button></div></div>';
    }
    // reuse session object for answer panel
    session = reviewSession;
    return phrasePracticeScreen(p, "Review", reviewSession.index, reviewSession.items.length, true);
  }

  function settingsScreen() {
    const v = pickVoice();
    const voiceName = v ? v.name + " (" + v.lang + ")" : "No Spanish voice found yet";
    return topbar("Settings", true) +
      '<div class="screen"><div class="card">' +
      '<label class="field" for="name">Your first name (optional)</label>' +
      '<input class="text" id="name" maxlength="24" value="' + esc(displayName()) + '" placeholder="Used in “Me llamo …”">' +
      '<div class="stack"><button class="btn" data-act="save-name">Save name</button></div>' +
      "</div>" +
      '<div class="card"><h3>Voice</h3><p class="muted small">The app uses your phone’s built-in Spanish voice. It prefers Mexican Spanish.</p>' +
      '<p><span class="pill">' + esc(voiceName) + "</span></p>" +
      '<button class="btn secondary" data-act="listen" data-text="Buenos días. Soy de la compañía de agua.">🔊 Test voice</button>' +
      "</div>" +
      '<div class="card"><h3>Microphone</h3><p class="muted small">' +
      (recognitionAvailable()
        ? "Speech recognition is available. If it fails, type your answer or use the dictation mic on the keyboard."
        : "This browser doesn’t offer speech recognition to the app. You can still type, use keyboard dictation, or tap an answer.") +
      "</p></div>" +
      '<div class="card install"><h3>Install on iPhone</h3><ol><li>Open this page in Safari.</li><li>Tap the Share button.</li><li>Tap Add to Home Screen.</li></ol></div>' +
      '<div class="card"><h3>Progress</h3><p class="muted small">Saved only on this phone.</p>' +
      '<button class="btn ghost" data-act="reset">Reset progress</button></div>' +
      "</div>";
  }

  // ---------- actions ----------
  function bind() {
    app.querySelectorAll("[data-act]").forEach((el) => {
      el.addEventListener("click", (ev) => {
        unlockAudio();
        handle(el.getAttribute("data-act"), el);
      });
    });
    const typed = document.getElementById("typed");
    if (typed) {
      typed.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); submitTyped(); }
      });
    }
  }

  function handle(act, el) {
    if (act === "home") { reviewSession = null; setView({ name: "home" }); }
    else if (act === "back") goBack();
    else if (act === "settings") setView({ name: "settings" });
    else if (act === "lessons") setView({ name: "lessons" });
    else if (act === "practice") { reviewSession = null; setView({ name: "practice" }); }
    else if (act === "review") { reviewSession = null; setView({ name: "review" }); }
    else if (act === "continue") startLesson(Math.min(nextLessonId(), LESSONS.length));
    else if (act === "open-lesson") startLesson(Number(el.getAttribute("data-id")));
    else if (act === "lesson-begin") beginLesson();
    else if (act === "listen") speak(el.getAttribute("data-text"), false);
    else if (act === "slow") speak(el.getAttribute("data-text"), true);
    else if (act === "reveal") { session.revealed = true; render(); }
    else if (act === "mic") startMic();
    else if (act === "check") submitTyped();
    else if (act === "hint") { session.showHint = true; render(); }
    else if (act === "choices") showChoices();
    else if (act === "pick") pickChoice(Number(el.getAttribute("data-i")));
    else if (act === "said") selfSaid();
    else if (act === "continue-step") continueStep();
    else if (act === "replay") { if (session.lastThem) speak(session.lastThem.es, false); }
    else if (act === "replay-slow") { if (session.lastThem) speak(session.lastThem.es, true); }
    else if (act === "advance-them") advanceThem();
    else if (act === "finish-convo") finishConvo();
    else if (act === "next-lesson") startLesson(session.lesson.id + 1);
    else if (act === "start-practice") startPractice(el.getAttribute("data-id"));
    else if (act === "surprise") {
      const open = SCENARIOS.filter((sc) => completedCount() + 1 >= sc.minLesson);
      const pool = open.length ? open : SCENARIOS.slice(0, 1);
      startPractice(pool[Math.floor(Math.random() * pool.length)].id);
    }
    else if (act === "review-begin") beginReview();
    else if (act === "save-name") {
      const input = document.getElementById("name");
      state.name = (input.value || "").trim().slice(0, 24);
      save();
      setView({ name: "settings" });
    }
    else if (act === "reset") {
      if (confirm("Reset all progress on this phone?")) {
        const keepName = state.name;
        state = defaultState();
        state.name = keepName;
        save();
        setView({ name: "home" });
      }
    }
  }

  function goBack() {
    if (view.name === "lesson" || view.name === "talk" || view.name === "lessons" || view.name === "practice" || view.name === "review" || view.name === "settings") {
      setView({ name: "home" });
    } else setView({ name: "home" });
  }

  function beginLesson() {
    const s = session;
    if (s.review.length) {
      s.phase = "review";
      s.reviewIndex = 0;
    } else {
      s.phase = "teach";
      s.index = 0;
    }
    s.feedback = null;
    render();
    const p = currentPhrase();
    if (p) speak(p.es, false);
  }

  function currentPhrase() {
    const s = session;
    if (!s) return null;
    if (s.phase === "review") return s.review ? s.review[s.reviewIndex] : (s.items && s.items[s.reviewIndex]);
    if (s.kind === "review") return s.items[s.index];
    if (s.phase === "teach") return s.lesson.phrases[s.index];
    return null;
  }

  function beginReview() {
    const items = missedList().slice(0, 10);
    reviewSession = {
      kind: "review",
      phase: "review",
      items,
      index: 0,
      reviewIndex: 0,
      feedback: null,
      attempts: 0,
      score: { ok: 0, miss: 0 },
    };
    session = reviewSession;
    render();
    if (items[0]) speak(items[0].es, false);
  }

  function submitTyped() {
    const input = document.getElementById("typed");
    const text = input ? input.value.trim() : "";
    if (!text) return;
    grade(text);
  }

  function startMic() {
    const s = session;
    if (!s) return;
    s.listening = true;
    s.feedback = { kind: "info", html: "Listening… speak now." };
    render();
    listenOnce((alts) => {
      s.listening = false;
      s.heard = alts[0] || "";
      // grade best alternative
      const okAlt = alts.find((a) => wouldAccept(a));
      grade(okAlt || alts[0] || "");
    }, (err) => {
      s.listening = false;
      if (err && err !== "empty") {
        s.feedback = { kind: "info", html: "Couldn’t hear that. Type your answer, use the keyboard mic, or tap an answer." };
        render();
      } else if (err === "empty") {
        s.feedback = { kind: "info", html: "I didn’t catch that. Try again, or type it." };
        render();
      }
    });
  }

  function wouldAccept(text) {
    const s = session;
    if (!s) return false;
    if (inPhrasePhase()) {
      const p = phraseForGrading();
      return p && matchesAny(text, expandTargets(p.es, p.alt));
    }
    const convo = currentConvo();
    const node = convo && convo.nodes[s.nodeId];
    if (!node || node.who !== "you") return false;
    return node.answers.some((a) => matchesAny(text, expandTargets(a.es, a.alt)));
  }

  function inPhrasePhase() {
    const s = session;
    if (!s) return false;
    if (s.kind === "review") return true;
    return s.phase === "teach" || s.phase === "review";
  }

  function phraseForGrading() {
    const s = session;
    if (s.kind === "review") return s.items[s.index];
    if (s.phase === "review") return s.review[s.reviewIndex];
    if (s.phase === "teach") return s.lesson.phrases[s.index];
    return null;
  }

  function grade(text) {
    const s = session;
    if (!s || s.canContinue) return;
    s.heard = text;
    if (inPhrasePhase()) gradePhrase(text);
    else gradeConvo(text);
  }

  function gradePhrase(text) {
    const s = session;
    const p = phraseForGrading();
    if (!p) return;
    if (matchesAny(text, expandTargets(p.es, p.alt))) {
      markHit(p);
      s.score.ok++;
      s.feedback = { kind: "ok", html: "¡Muy bien! " + esc(fill(p.es)) };
      s.canContinue = true;
      speak(p.es, false);
    } else {
      s.attempts++;
      s.score.miss++;
      markMiss(p);
      if (s.attempts >= 2) {
        s.feedback = { kind: "no", html: "Close. The phrase is <strong>" + esc(fill(p.es)) + "</strong>. We’ll bring it back later." };
        s.canContinue = true;
        s.showHint = true;
      } else {
        s.feedback = { kind: "no", html: "Not quite. Listen again and try once more." + (text ? "<br><span class=\"small\">Heard: " + esc(text) + "</span>" : "") };
      }
    }
    render();
  }

  function gradeConvo(text) {
    const s = session;
    const convo = currentConvo();
    const node = convo.nodes[s.nodeId];
    if (!node || node.who !== "you") return;
    let matched = null;
    for (const a of node.answers) {
      if (matchesAny(text, expandTargets(a.es, a.alt))) { matched = a; break; }
    }
    // also accept a known phrase that is a reasonable reply if it matches any answer loosely already handled
    if (matched) {
      s.score.ok++;
      const ph = findPhraseFor(matched.es);
      if (ph) markHit(ph);
      s.history.push({ who: "you", es: matched.es, en: "" });
      s.pendingNext = matched.next;
      s.feedback = { kind: "ok", html: praise() };
      s.canContinue = true;
    } else {
      s.attempts++;
      s.score.miss++;
      const hint = node.answers[0];
      const ph = findPhraseFor(hint.es);
      if (ph) markMiss(ph);
      if (s.attempts >= 2) {
        s.history.push({ who: "you", es: hint.es, en: "" });
        s.pendingNext = hint.next;
        s.feedback = { kind: "no", html: "That’s okay. A good answer is <strong>" + esc(fill(hint.es)) + "</strong>." };
        s.canContinue = true;
      } else {
        s.feedback = { kind: "no", html: "Not quite. Try again, or tap Hint." + (text ? "<br><span class=\"small\">Heard: " + esc(text) + "</span>" : "") };
      }
    }
    render();
  }

  function praise() {
    const bits = ["¡Muy bien!", "¡Bien!", "¡Así es!", "Good!"];
    return bits[Math.floor(Math.random() * bits.length)];
  }

  function selfSaid() {
    const s = session;
    const p = phraseForGrading();
    if (!p) return;
    markHit(p);
    s.score.ok++;
    s.feedback = { kind: "ok", html: "Good. Keep saying it out loud." };
    s.canContinue = true;
    render();
  }

  function showChoices() {
    const s = session;
    const convo = currentConvo();
    const node = convo.nodes[s.nodeId];
    if (!node || node.who !== "you") return;
    const good = node.answers.slice(0, 3).map((a) => ({ es: a.es, ok: true, next: a.next }));
    // one distractor from phrase bank
    const distract = BANK.filter((p) => !good.some((g) => norm(fill(g.es)) === norm(fill(p.es))));
    const d = distract[Math.floor(Math.random() * distract.length)];
    const list = good.slice();
    if (d) list.push({ es: d.es, ok: false });
    // shuffle
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    s.choiceList = list;
    s.choices = true;
    render();
  }

  function pickChoice(i) {
    const s = session;
    const c = s.choiceList[i];
    if (!c) return;
    if (c.ok) {
      s.choices = false;
      gradeConvo(fill(c.es));
    } else {
      s.attempts++;
      s.feedback = { kind: "no", html: "That one doesn’t fit here. Try another." };
      render();
    }
  }

  function continueStep() {
    const s = session;
    if (!s) return;
    s.canContinue = false;
    s.feedback = null;
    s.heard = "";
    s.showHint = false;
    s.choices = false;
    s.attempts = 0;

    if (s.kind === "review") {
      s.index++;
      if (s.index >= s.items.length) {
        s.done = true;
        state.reviewCount++;
        save();
        reviewSession = s;
        setView({ name: "review" });
        return;
      }
      render();
      speak(s.items[s.index].es, false);
      return;
    }

    if (s.phase === "review") {
      s.reviewIndex++;
      if (s.reviewIndex >= s.review.length) {
        s.phase = "teach";
        s.index = 0;
        render();
        speak(s.lesson.phrases[0].es, false);
      } else {
        render();
        speak(s.review[s.reviewIndex].es, false);
      }
      return;
    }

    if (s.phase === "teach") {
      s.index++;
      if (s.index >= s.lesson.phrases.length) {
        s.phase = "convo";
        s.history = [];
        s.finishedTalk = false;
        enterNode(s.lesson.convo.start, true);
        render();
      } else {
        render();
        speak(s.lesson.phrases[s.index].es, false);
      }
      return;
    }

    if (s.phase === "convo") {
      const next = s.pendingNext;
      s.pendingNext = null;
      if (!next || next === "end") {
        const convo = currentConvo();
        if (convo.nodes.end && !s.history.some((h) => h.es === convo.nodes.end.es)) {
          const line = lineOf(convo.nodes.end);
          s.history.push({ who: "them", es: line.es, en: line.en });
          s.lastThem = line;
          speak(line.es, false);
        }
        s.finishedTalk = true;
        s.nodeId = "end";
        render();
        return;
      }
      enterNode(next, true);
      render();
    }
  }

  function advanceThem() {
    const s = session;
    const convo = currentConvo();
    const node = convo.nodes[s.nodeId];
    if (node && node.next) enterNode(node.next, true);
    render();
  }

  function finishConvo() {
    const s = session;
    if (s.kind === "practice") {
      state.practiceCount++;
      save();
      s.phase = "done";
      render();
      return;
    }
    // lesson complete
    state.completed[s.lesson.id] = { at: Date.now(), ok: s.score.ok, miss: s.score.miss };
    s.lesson.phrases.forEach((p) => { state.learned[p.id] = true; });
    save();
    s.phase = "done";
    render();
  }

  // start
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }
  render();

  // expose for tests
  window.__spanish = {
    state: () => state,
    session: () => session,
    norm,
    similar,
  };
})();
