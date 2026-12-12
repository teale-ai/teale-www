/* The visit count (ticket O): counts only. One small call to our own API, POST /seen, made with
   navigator.sendBeacon and a string, so the browser sends it as text/plain without a preflight. It never waits, never
   tries again, swallows every failure without a word and changes nothing a visitor sees: with the API out of reach the
   page works exactly as before. Nothing is stored in the browser (no cookie, no localStorage, no sessionStorage, no
   IndexedDB) and no call carries an id of any kind. Every value is one word from a fixed list the API holds:
     page    this page (the script tag's data-page: a task, tasks, history, job)
     step    open (once a page load; the job page sends it itself, after its first answer), files, refused, download,
             leave (ticket P, below)
     device  phone, tablet or desktop (device() below)
     from    with open: where the visit came from, as one word (from() below); the address never leaves the browser
     test    true when the page was opened with our test key (?t=...; the key itself is never put in a call) or shows
             one of our test jobs
     auto    true when a program drives the browser (navigator.webdriver)
   app.js and job.js send their steps through window.tealeSeen(fields).
   The visit summary (ticket P): the page keeps what happened during this page load in its own memory and tells it in
   ONE summary of fixed words, the step leave, when the page is hidden (visibilitychange to hidden, and pagehide), and
   only when something changed since the summary it sent last. A later summary REPLACES the earlier one: it carries
   the earlier one whole, exactly as it was sent (without its own was), in was; the API takes one from the earlier
   one's count and adds one to the new one's, so a page load counts once however often its page is hidden and shown
   again. A page given back from the browser's back-and-forward store (pageshow with persisted) is a new page load: a
   new open, a new story. The words of a summary:
     on a page with a drop box (a task page, the directory of tasks): from; secs (how long the page was visible, as a
       range); depth (the last block of the page that was in view for at least a second: the word of its data-block
       attribute, so a new block needs a word in the API's list and no change here); and the drop box's own words,
       which app.js gives (box, files, file_kind: the ticket's kind, size, first, request, example, email, pressed,
       stop, end);
     on the job page: task, state (at the open), state_end, secs, saw_end, took, asked, answered (job.js gives them).
   The history page sends no summary.
   The ad words (ticket Q), only while the price door is switched on (ADS, which the build says as it publishes this
   script): a visit that came from a paid ad gets one of four from words in place of the one from() gives (google_ads,
   bing_ads, chatgpt_ads, other_ads: paid() below, from the address the visitor arrived with; the address never leaves
   the browser) and ad, the slot of its ad (a01 to a40, or none); a visit that was not paid has no ad at all. Both go
   with the open, the summary and (app.js, through visit()) the hand-in. The job page of a door job says door, and the
   share buttons are counted (step share, job.js).
   The drop box (ticket M): the summary's request gets one more word, usual (the page wrote the task's usual request
   into the empty box at the start press and sent it). A task page now tells our own pages that a visit came from it
   (app.js sets its referrer policy to same-origin once the test key is gone and the address holds no query; outside
   sites still get nothing): from() reads only whether the earlier page was ours, from its host and the first part of
   its path, which on teale.com names one of our task pages when it is in TASKS (the build writes the list as it
   publishes this script). The address itself never leaves the browser.
   The hand-in that survives (ticket R): the drop box's summary gets one more word, again (0, 1 or 2: the tries app.js
   made by itself for the last press after the connection broke off). A page load that was hidden while it sent, came
   back and got through says sent in its next summary, which replaces the one that said sending, as every later
   summary does; sending stays only for a page hidden for good while a send or a wait for a try was on.
   In node (the tests) only the pure functions and the fixed lists are given out. */
(function () {
  "use strict";
  var TEALE = ["teale.com", "www.teale.com"];
  var OURS = ["tasks", "history", "job"];   // our pages on teale.com that can send a referrer, besides the task pages
  // ticket M: the task pages' first path part (build.py writes the list of tasks.json as it publishes this script)
  var TASKS = ["bank-statement-to-excel", "restore-old-photo", "remove-from-photo", "colorize-photo", "scan-to-word"];
  var WORDS = ["google", "bing", "duckduckgo", "yahoo", "brave", "chatgpt", "perplexity", "claude", "gemini",
               "copilot"];
  var ENGINES = [   // [word, the host or the end of it]; the first that fits wins, so gemini comes before google
    ["gemini", "gemini.google.com"], ["gemini", "bard.google.com"], ["google", "google"],
    ["copilot", "copilot.microsoft.com"], ["copilot", "copilot.cloud.microsoft"], ["bing", "bing.com"],
    ["duckduckgo", "duckduckgo.com"], ["yahoo", "yahoo"], ["brave", "search.brave.com"],
    ["chatgpt", "chatgpt.com"], ["chatgpt", "chat.openai.com"], ["perplexity", "perplexity.ai"],
    ["claude", "claude.ai"]
  ];
  // ticket P: the fixed lists of a summary (the same as the API's, lib/dpfunnel.py)
  var SECS = ["0-4", "5-14", "15-29", "30-59", "60-179", "180-599", "600+"];   // seconds, as a range
  var SECS_FROM = [0, 5, 15, 30, 60, 180, 600];                                 // where each range starts
  var KINDS = ["jpeg", "png", "webp", "heic", "pdf", "docx"];   // the first file's kind by its first bytes, else other
  // what stopped the person last: the page's own checks, the API's refusals a drop box can show, network (an upload
  // that broke off); any other code is other
  var STOPS = ["no_file", "too_many", "too_big", "empty_file", "wrong_type", "no_instruction", "no_email", "origin",
               "bad_form", "bad_task", "instruction_too_long", "bad_email", "body_too_big", "busy_hour",
               "limit_source", "queue_full", "storage_full", "busy_uploads", "busy_unpaid", "timeout", "store_failed",
               "busy_source", "limit_day_source", "limit_day", "network", "other"];
  var AGAIN = ["0", "1", "2"];   // ticket R: the tries the page made by itself for the last press
  var MB = 1048576;
  // ticket Q: the ad words. A click mark names the ad network itself; else utm_medium names paid traffic (as Google
  // Analytics reads it: anything with cp in it, ppc, retargeting, anything starting paid; and display, banner, ad, ads,
  // sem) and utm_source says where. The slot of the ad is utm_content, a01 to a40; anything else there is none.
  var ADS_FROM = ["google_ads", "bing_ads", "chatgpt_ads", "other_ads"];
  var MARKS = [["google_ads", "gclid"], ["google_ads", "gbraid"], ["google_ads", "wbraid"], ["bing_ads", "msclkid"]];
  var SOURCES = [["google_ads", /google|adwords/], ["bing_ads", /bing|microsoft|msn/], ["chatgpt_ads", /chatgpt|openai/]];
  var PAID_MEDIUM = /^(.*cp.*|ppc|retargeting|paid.*|display|banner|ads?|sem)$/;
  var SLOT = /^a(0[1-9]|[1-3][0-9]|40)$/;
  // the price door's switch as published (build.py writes true here while tasks.json door.on is true)
  var ADS = true;

  // phone: a coarse main pointer (a finger) and a short side under 600 CSS pixels; tablet: a coarse main pointer and
  // a short side of 600 to 1099; desktop: everything else (a fine main pointer, or a finger on a screen 1100 or more
  // across its short side)
  function device(width, height, coarse) {
    var short = Math.min(width, height);
    if (!coarse || !(short > 0)) return "desktop";
    return short < 600 ? "phone" : short < 1100 ? "tablet" : "desktop";
  }

  function engine(host) {
    for (var i = 0; i < ENGINES.length; i++) {
      var name = ENGINES[i][1];
      if (name.indexOf(".") < 0) {     // google, yahoo: any of their country hosts (www.google.co.uk, uk.yahoo.com)
        if (new RegExp("(^|\\.)" + name + "\\.[a-z.]+$").test(host)) return ENGINES[i][0];
      } else if (host === name || host.slice(-name.length - 1) === "." + name) {
        return ENGINES[i][0];
      }
    }
    return null;
  }

  // where a visit came from, as one word: from the HOST of the referring address (and on our own hosts the first
  // part of its path), or from utm_source when there is no referring address; here is this page's own host, tasks the
  // task pages' first path part (ticket M; TASKS when not given)
  function from(referrer, search, here, tasks) {
    var host = "", path = "";
    var m = /^https?:\/\/([^\/?#:]+)(?::\d+)?([^?#]*)/i.exec(referrer || "");
    if (m) { host = m[1].toLowerCase(); path = m[2]; }
    else if (referrer) return "other";   // an app's own address (android-app://...): somewhere, not nowhere
    if (!host) {
      var u = /[?&]utm_source=([^&#]*)/.exec(search || "");
      if (!u) return "none";
      var source = "";
      try { source = decodeURIComponent(u[1].replace(/\+/g, " ")).toLowerCase(); } catch (e) { return "other"; }
      source = source.replace(/^https?:\/\//, "").replace(/[\/?#].*$/, "");
      if (!source) return "none";
      return WORDS.indexOf(source) >= 0 ? source : engine(source) || "other";
    }
    var first = path.split("/")[1] || "";
    var teale = TEALE.indexOf(host) >= 0;
    if (teale || host === String(here || "").toLowerCase()) {
      if (first === "job") return "job";
      if (teale && OURS.indexOf(first) < 0 && (tasks || TASKS).indexOf(first) < 0) return "teale";
      return "own";
    }
    return engine(host) || "other";
  }

  // ticket Q: one value of the address's query, decoded, trimmed and in lower case; null when it is not there
  function param(search, name) {
    var m = new RegExp("[?&]" + name + "=([^&#]*)").exec(search || "");
    if (!m) return null;
    try { return decodeURIComponent(m[1].replace(/\+/g, " ")).trim().toLowerCase(); } catch (e) { return ""; }
  }

  // ticket Q: a visit from a paid ad, from the query of the address it arrived with: { from: one of ADS_FROM, ad: a
  // slot or none }; null when the visit was not paid (then from() says where it came from)
  function paid(search) {
    var word = null, i;
    for (i = 0; i < MARKS.length && !word; i++) if (param(search, MARKS[i][1]) !== null) word = MARKS[i][0];
    if (!word) {
      var medium = param(search, "utm_medium") || "", source = param(search, "utm_source") || "";
      if (!medium || !source || !PAID_MEDIUM.test(medium)) return null;
      word = "other_ads";
      for (i = 0; i < SOURCES.length; i++) {
        if (SOURCES[i][1].test(source)) { word = SOURCES[i][0]; break; }
      }
    }
    var slot = param(search, "utm_content");
    return { from: word, ad: slot && SLOT.test(slot) ? slot : "none" };
  }

  // ---------- ticket P: the summary's pure functions ----------
  function range(secs) {   // a number of seconds as one of SECS (an unknown or negative number as the first)
    var word = SECS[0];
    for (var i = 0; i < SECS.length; i++) if (secs >= SECS_FROM[i]) word = SECS[i];
    return word;
  }

  function size(bytes) {   // the largest file: under 1 MB, under 5 MB, under 25 MB, over
    if (typeof bytes !== "number") return "none";
    return bytes < MB ? "lt1" : bytes < 5 * MB ? "lt5" : bytes < 25 * MB ? "lt25" : "over";
  }

  // the summary of a page with a drop box, from what the page holds: s.from, s.secs (seconds visible), s.depth (the
  // word of the last block read), and app.js's: s.box, s.files (how many held), s.kind (the first file's, by its first
  // bytes), s.size (the largest file's bytes), s.first (seconds from the open to the first file, or null), s.typed,
  // s.example (the number of the example pressed last, or 0), s.usual (ticket M: the usual request was written into
  // the empty box and sent, and the box not changed since), s.email, s.pressed, s.stop, s.sending, s.sent, s.again
  // (ticket R: the tries made by itself for the last press)
  function dropSummary(s) {
    var held = s.files || 0;
    var out = {
      from: s.from, secs: range(s.secs), depth: s.depth || "none", box: !!s.box,
      files: held >= 3 ? "3+" : String(held),
      file_kind: !held ? "none" : KINDS.indexOf(s.kind) >= 0 ? s.kind : "other",
      size: held ? size(s.size) : "none",
      first: typeof s.first === "number" ? range(s.first) : "none",
      request: s.usual ? "usual" : s.typed ? (s.example ? "both" : "typed") : s.example ? "example" : "none",
      example: s.example >= 1 && s.example <= 3 ? String(s.example) : "none",
      email: !!s.email, pressed: !!s.pressed,
      stop: !s.stop ? "none" : STOPS.indexOf(s.stop) >= 0 ? s.stop : "other",
      end: s.sent ? "sent" : s.sending ? "sending" : s.pressed ? "stopped" : "left",
      again: AGAIN.indexOf(String(s.again)) >= 0 ? String(s.again) : "0"
    };
    if (s.ad) out.ad = s.ad;   // ticket Q: a paid visit's ad slot
    return out;
  }

  // the summary of the job page: s.task (a task of ours, or null), s.state (the state at the open), s.stateEnd, s.secs
  // and job.js's s.sawEnd, s.took, s.asked, s.answered, and (ticket Q) s.door, the page of a door job
  function jobSummary(s) {
    var out = { task: s.task || "none", state: s.state || "none", state_end: s.stateEnd || "none", secs: range(s.secs),
                saw_end: !!s.sawEnd, took: !!s.took, asked: !!s.asked, answered: !!s.answered };
    if (s.door) out.door = true;
    return out;
  }

  // the replace rule: the body to send for a summary, given the one sent last (null: none yet). Nothing to send when it
  // says what the last one said; else the summary, with the last one whole, exactly as it was sent, in was
  function replaceBody(last, body) {
    if (last && JSON.stringify(last) === JSON.stringify(body)) return null;
    if (!last) return body;
    var out = {};
    for (var k in body) if (Object.prototype.hasOwnProperty.call(body, k)) out[k] = body[k];
    out.was = last;
    return out;
  }

  // a block is in view when at least half of it is visible, or, for one taller than the window, when it fills at least
  // half of the window (top and bottom as the window sees them; height the window's)
  function inView(top, bottom, height) {
    var visible = Math.min(bottom, height) - Math.max(top, 0);
    return visible > 0 && visible >= Math.min(bottom - top, height) / 2;
  }

  if (typeof module === "object" && module.exports) {   // node: the tests of the pure functions and the lists
    module.exports = { device: device, from: from, range: range, size: size, dropSummary: dropSummary,
                       jobSummary: jobSummary, replaceBody: replaceBody, inView: inView, SECS: SECS, KINDS: KINDS,
                       STOPS: STOPS, paid: paid, ADS_FROM: ADS_FROM, ADS: ADS, TASKS: TASKS, AGAIN: AGAIN };
    return;
  }

  var me = document.currentScript;
  var API = document.body.getAttribute("data-api");
  var PAGE = me && me.getAttribute("data-page");
  var DEVICE = "desktop", TEST = false;
  try {
    DEVICE = device(window.innerWidth, window.innerHeight,
                    !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches));
  } catch (e) { DEVICE = "desktop"; }
  // the test key: only whether there is one, read before app.js drops it from the address bar
  try { TEST = !!new URLSearchParams(location.search).get("t"); } catch (e) { TEST = false; }

  function build(fields) {
    var body = { page: PAGE, device: DEVICE };
    for (var k in fields) if (Object.prototype.hasOwnProperty.call(fields, k) && k !== "test") body[k] = fields[k];
    if (TEST || fields.test === true) body.test = true;
    if (navigator.webdriver) body.auto = true;
    return body;
  }
  function post(body) {
    try {
      if (!API || !PAGE) return;
      var text = JSON.stringify(body);
      if (navigator.sendBeacon) { navigator.sendBeacon(API + "/seen", text); return; }
      var x = new XMLHttpRequest();   // only where there is no sendBeacon: a string is text/plain here too
      x.open("POST", API + "/seen");
      x.onerror = x.ontimeout = function () {};
      x.send(text);
    } catch (e) { /* counted or not, the page goes on */ }
  }
  function send(fields) {
    try { post(build(fields)); } catch (e) { /* counted or not, the page goes on */ }
  }

  // ---------- ticket P: this page load's story, in this page's memory only ----------
  function now() { return Date.now(); }
  var FROM = "none", AD = null, story = null, given = null, kind = null, renew = [], blocks = [], pending = false;
  function arrival() {   // where this visit came from: a paid ad's words (ticket Q, only with ADS), else from()
    var p = ADS ? paid(location.search) : null;
    FROM = p ? p.from : from(document.referrer, location.search, location.hostname);
    AD = p ? p.ad : null;
  }
  function opened() {    // the open of this page load, with the ad slot of a paid visit
    var f = { step: "open", from: FROM };
    if (AD) f.ad = AD;
    return f;
  }
  try { arrival(); } catch (e) { FROM = "none"; AD = null; }
  function visible() { return document.visibilityState !== "hidden"; }
  function newStory() {
    story = { opened: now(), shownMs: 0, shownSince: visible() ? now() : null, reached: -1, since: [], last: null };
  }
  function shown() { return story.shownMs + (story.shownSince !== null ? now() - story.shownSince : 0); }
  function pause() {   // the page is hidden: its visible time stops, and a block must be in view again for a second
    story.shownMs = shown();
    story.shownSince = null;
    story.since = [];
  }
  function look() {    // the blocks in view now; one that stays in view for a second has been read
    try {
      if (!visible() || !blocks.length) return;
      var height = window.innerHeight || document.documentElement.clientHeight, t = now();
      for (var i = 0; i < blocks.length; i++) {
        var r = blocks[i][0].getBoundingClientRect();
        if (!inView(r.top, r.bottom, height)) { story.since[i] = null; continue; }
        if (story.since[i] == null) { story.since[i] = t; setTimeout(look, 1050); }
        else if (t - story.since[i] >= 1000 && i > story.reached) story.reached = i;
      }
    } catch (e) { /* the depth stays as it was */ }
  }
  function scrolled() {    // at most one look a frame while the page scrolls
    if (pending) return;
    pending = true;
    var then = function () { pending = false; look(); };
    try {
      if (window.requestAnimationFrame) window.requestAnimationFrame(then);
      else setTimeout(then, 50);
    } catch (e) { pending = false; }
  }
  function summarize() {   // the summary, sent when it says something new
    try {
      if (!given || !API || !PAGE) return;
      var own = given(), secs = shown() / 1000, words;
      if (kind === "job") {
        own.secs = secs;
        words = jobSummary(own);
      } else {
        own.from = FROM;
        if (AD) own.ad = AD;
        own.secs = secs;
        own.depth = story.reached >= 0 ? blocks[story.reached][1] : "none";
        words = dropSummary(own);
      }
      var fields = { step: "leave" };
      for (var k in words) if (Object.prototype.hasOwnProperty.call(words, k)) fields[k] = words[k];
      if (own.test === true) fields.test = true;    // the job page showing one of our test jobs
      var body = build(fields), out = replaceBody(story.last, body);
      if (!out) return;
      post(out);
      story.last = body;
    } catch (e) { /* counted or not, the page goes on */ }
  }
  newStory();
  try {
    blocks = Array.prototype.map.call(document.querySelectorAll("[data-block]"), function (el) {
      return [el, el.getAttribute("data-block")];
    });
  } catch (e) { blocks = []; }
  document.addEventListener("visibilitychange", function () {
    if (!visible()) { pause(); summarize(); }
    else { story.shownSince = now(); look(); }
  });
  window.addEventListener("pagehide", function () { pause(); summarize(); });
  window.addEventListener("pageshow", function (e) {
    if (!e.persisted) return;
    try {       // a page given back from the back-and-forward store: a new page load
      newStory();
      arrival();
      for (var i = 0; i < renew.length; i++) { try { renew[i](); } catch (err) { /* the next one goes on */ } }
      if (PAGE !== "job") send(opened());
      look();
    } catch (err) { /* counted or not, the page goes on */ }
  });
  window.addEventListener("scroll", scrolled, { passive: true });
  window.addEventListener("resize", scrolled);
  setTimeout(look, 0);

  send.device = DEVICE;
  // app.js and job.js: summary(fn, "drop" or "job") gives the page's own words at the time of a summary; since() is
  // the seconds from this page load's open; renew(fn) runs fn when a page load starts again from the back-and-forward
  // store
  send.summary = function (fn, pageKind) { given = fn; kind = pageKind; };
  send.since = function () { return (now() - story.opened) / 1000; };
  send.renew = function (fn) { renew.push(fn); };
  // ticket Q: this visit's words for a hand-in (app.js), only while the door is switched on: { from, ad } (ad null
  // when the visit was not paid); null when it is off
  send.visit = function () { return ADS ? { from: FROM, ad: AD } : null; };
  window.tealeSeen = send;
  if (PAGE && PAGE !== "job") send(opened());
})();
