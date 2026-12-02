/* The job page: reads the job id from the address's fragment (never sent to this site's server), asks the API how
   the job is doing, and shows the finished files: a download button for each, pictures also on the page. A lost
   connection is said plainly and tried again. Nothing is stored in the browser.
   The visit count (ticket O, seen.js): open once, after the first answer about the job (with its task and its state
   as one word), and download when a download button is pressed (with the file's number). The page's own pictures
   carry the mark ?shown=1, so the API can tell a picture shown from a file taken; the buttons do not.
   Ticket P: the visit summary (seen.js) gets this page load's own words from here: the job's task, its state at the
   open and at the end, whether this page load watched it reach an end state, whether a download was pressed, whether
   the question below was shown and answered. "Did you get what you needed?": once the result is there and a download
   was pressed, or the result has been on the screen for LOOK_SECS seconds, one quiet line below the result (never
   over it, never moving it) asks it with three buttons, then the reasons as buttons after partly or no, then a short
   thank-you; never for a job that ended needs_info or failed. The answer goes to the job's own address
   (POST /jobs/<id>/feedback), silently, and belongs to the job only. Its words come from the page data (tasks.json
   feedback), and so does any further line after a yes that the data holds.
   The price door (ticket Q; its words, the pay step's and the share line's, are in the page data only while the door
   is switched on): a door job (the API says door: true) waiting for its pay press shows what was handed in, its price
   (the job's own, from the API) and ONE button that leads to paying; pressing it calls the job's pay step with the
   mode door, which takes no money and starts the job, and the page says at once, and from then on, that this job is
   on us; then it goes on as every job page does. Before the press the link to another job is hidden, so the only way
   on is the button. Every call to seen.js of a door job's page says door (and its state unpaid while it waits). After
   a yes, every done job's page asks for a share: plain links to each network's own share address (the task page's
   address on teale.com, built into the data; never this job's), opened in a new tab, and a button that copies the
   address; each network counted once a page load (step share). */
(function () {
  "use strict";
  var API = document.body.getAttribute("data-api");
  var DATA = JSON.parse(document.getElementById("dp-tasks").textContent);
  var SENT = DATA.sent, ST = SENT.states;
  var id = (location.hash || "").replace(/^#/, "");
  var stateEl = document.getElementById("job-state");
  var msgEl = document.getElementById("job-msg");
  var timeEl = document.getElementById("job-time");
  var resend = document.getElementById("job-resend");
  var results = document.getElementById("results");
  var netEl = document.getElementById("job-net");
  var again = document.getElementById("again");
  var title = document.getElementById("job-title");
  var started = Date.now();
  var misses = 0;
  var shown = "";
  var PICTURES = { "image/jpeg": 1, "image/png": 1, "image/webp": 1 };
  var seen = window.tealeSeen || function () {};
  var opened = false, ours = false;   // ours: one of our test jobs (the API says test: true)
  var FB = DATA.feedback || null, askEl = document.getElementById("job-ask");
  // ticket Q: the pay step's words and the share line's (none while the door is switched off)
  var DOOR = DATA.door || null, SHARE = DATA.share || null, payEl = document.getElementById("job-pay");
  var door = false, jobWords = {}, shared = {}, paying = false, onUs = false;
  var LOOK_SECS = 20;                 // the result on the screen this long, and the question comes
  var looked = 0, lookTimer = null, asking = false, lines = 0, last = { task: null, state: null };
  // this page load's story for the visit summary (ticket P)
  var story = { task: null, state: null, stateEnd: null, sawEnd: false, took: false, asked: false, answered: false };
  var END = { done: 1, needs_info: 1, failed: 1 };
  if (seen.summary) seen.summary(function () {      // test: one of our test jobs, as on the open
    return { task: story.task, state: story.state, stateEnd: story.stateEnd, sawEnd: story.sawEnd, took: story.took,
             door: door, asked: story.asked, answered: story.answered, test: ours };
  }, "job");
  if (seen.renew) seen.renew(function () {    // a new page load from the back-and-forward store: a new open
    opened = false;
    story = { task: story.task, state: story.stateEnd, stateEnd: story.stateEnd, sawEnd: false, took: false,
              asked: asking && !story.answered, answered: false };
    if (last.state) counted(last.task, last.state);
  });
  var WORD = { awaiting_payment: "waiting", received: "waiting", working: "working", done: "done",
               needs_info: "needs_info", failed: "failed" };   // anything else, and no job at all: gone

  function counted(task, state) {   // the open of this page load, once
    var word = door && state === "awaiting_payment" ? "unpaid" : WORD[state] || "gone";
    last = { task: task, state: state };
    if (task && DATA.tasks[task]) story.task = task;
    if (story.state === null) story.state = word;
    if (END[word] && story.stateEnd && !END[story.stateEnd] && story.stateEnd !== "gone") story.sawEnd = true;
    story.stateEnd = word;
    if (opened) return;
    opened = true;
    var f = { step: "open", state: word, test: ours };
    if (task && DATA.tasks[task]) f.task = task;
    seen(mark(f));
  }
  function mark(f) {   // ticket Q: a door job's page says so in every call
    if (door) f.door = true;
    return f;
  }

  function net(text) { netEl.textContent = text || ""; netEl.className = "status" + (text ? " bad" : ""); }
  function end(state, msg) {
    stateEl.textContent = state;
    msgEl.textContent = msg || "";
    timeEl.textContent = "";
    resend.hidden = true;
  }
  function size(n) {
    return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
  }
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(id)) { end(SENT.bad_link); counted(null, "gone"); return; }

  function files(list, task) {
    var key = list.map(function (r) { return r.url; }).join("|");
    if (key === shown) return;
    shown = key;
    results.innerHTML = "";
    list.forEach(function (r) {
      if (typeof r.url !== "string" || r.url.indexOf(API + "/") !== 0) return;   // only our own API's files
      var div = document.createElement("div");
      div.className = "result";
      var a = document.createElement("a");
      a.className = "btn btn-primary";
      a.href = r.url;
      a.textContent = "Download " + r.name + " (" + size(r.bytes || 0) + ")";
      a.addEventListener("click", function () {
        if (task && r.n >= 1 && r.n <= 9) seen(mark({ step: "download", task: task, n: String(r.n), test: ours }));
        story.took = true;
        ask(task);
      });
      div.appendChild(a);
      if (PICTURES[r.type]) {
        var img = document.createElement("img");
        img.src = r.url + "?shown=1";   // the page's own picture: never counted as taken
        img.alt = "Your finished file " + r.n;
        img.loading = "lazy";
        div.appendChild(img);
      }
      results.appendChild(div);
    });
  }
  function render(j) {
    var t = DATA.tasks[j.task];
    if (t) {
      title.textContent = t.h1;
      again.href = "/" + t.slug + "/";
      again.textContent = "Start another job: " + t.card;
    }
    var typical = t ? "Typical time for this task: " + t.typical + "." : "";
    door = j.door === true && !!DOOR && !!payEl;   // ticket Q: a door job, while the door is switched on
    jobWords = { from: j.from, ad: j.ad };
    again.parentNode.hidden = door && j.state === "awaiting_payment";
    if (door && j.state === "awaiting_payment") {   // its pay step: nothing else to wait for until it is pressed
      end(DOOR.waiting, DOOR.handed.replace("{files}", j.files === 1 ? DOOR.one_file
                                                      : DOOR.many_files.replace("{n}", j.files)));
      payStep(j);
      return true;
    }
    if (door) said();
    if (j.state === "awaiting_payment") {   // a job made before the promotion that was never started
      end(ST.awaiting_payment);
      var link = document.getElementById("job-resend-link");
      link.href = t ? "/" + t.slug + "/" : "/tasks/";
      link.textContent = ST.send_again;
      resend.hidden = false;
      return true;
    }
    if (j.state === "received") {
      stateEl.textContent = j.position > 0 ? ST.received_behind.replace("{n}", j.position) : ST.received_next;
      // the Mac was busy: the job waits in line for its next try (ticket I)
      msgEl.textContent = j.retry ? ST.retry + " " + ST.leave_open : ST.leave_open;
      timeEl.textContent = typical;
      return false;
    }
    if (j.state === "working") {
      stateEl.textContent = ST.working;
      msgEl.textContent = ST.leave_open;
      timeEl.textContent = typical;
      return false;
    }
    if (j.state === "done") {
      end(ST.done, j.message && j.message !== ST.done ? j.message : "");
      files(j.results || [], DATA.tasks[j.task] ? j.task : null);
      if ((j.results || []).length) watch(DATA.tasks[j.task] ? j.task : null);
      return true;
    }
    if (j.state === "needs_info" || j.state === "failed") {
      var why = (j.message || "").indexOf(ST[j.state]) === 0 ? j.message.slice(ST[j.state].length) : j.message;
      end(ST[j.state], (why || "").trim());
      return true;
    }
    end(ST.earlier);   // a job from before ticket E keeps its old state until it is deleted
    return true;
  }
  // ticket Q: the pay step of a door job, which charges nothing
  function money(price) {   // the job's own price from the API: {amount: "5.00", currency: "USD"} -> $5
    var a = price && price.amount ? String(price.amount) : "";
    if (!a) return "";
    if (price.currency !== "USD") return a + " " + price.currency;
    return "$" + (/\.00$/.test(a) ? a.slice(0, -3) : a);
  }
  function payStep(j) {
    if (paying || payEl.querySelector("button")) return;
    var cost = money(j.price);
    payEl.innerHTML = "";
    var p = document.createElement("p");
    p.textContent = DOOR.price.replace("{price}", cost);
    var b = document.createElement("button");
    b.type = "button";
    b.id = "pay-btn";
    b.className = "btn btn-primary";
    b.textContent = DOOR.pay.replace("{price}", cost);
    var st = document.createElement("p");
    st.className = "status";
    st.setAttribute("role", "alert");
    b.addEventListener("click", function () { press(b, st); });
    payEl.appendChild(p);
    payEl.appendChild(b);
    payEl.appendChild(st);
    payEl.hidden = false;
  }
  function press(b, st) {   // the job's own pay step, mode door; never waited on twice, never tried again by itself
    if (paying) return;
    paying = true;
    var label = b.textContent;
    b.disabled = true;
    b.textContent = DOOR.sending;
    st.textContent = "";
    st.className = "status";
    function back(text) {
      paying = false;
      b.disabled = false;
      b.textContent = label;
      st.textContent = text;
      st.className = "status bad";
    }
    var x = new XMLHttpRequest();
    x.open("POST", API + "/jobs/" + encodeURIComponent(id) + "/pay");
    x.timeout = 20000;
    x.onload = function () {
      var a = null;
      try { a = JSON.parse(x.responseText); } catch (e) { a = null; }
      if (x.status === 200 && a && a.ok) {
        said(true);
        paying = false;
        poll();
        return;
      }
      var code = a && typeof a.error === "string" ? a.error : "other";
      back(DOOR.refusals[code] || SENT.refusals[code] || (a && a.message) || SENT.refusals.other);
    };
    x.onerror = x.ontimeout = function () { back(SENT.lost); };
    x.send(JSON.stringify({ mode: "door" }));   // a string: text/plain, so no preflight
  }
  function said(now) {      // this job is on us: at once after the press, and from then on
    if (onUs) return;
    onUs = true;
    payEl.innerHTML = "";
    var p = document.createElement("p");
    p.className = "on-us";
    p.textContent = DOOR.on_us;
    payEl.appendChild(p);
    payEl.hidden = false;
    if (now) {
      p.tabIndex = -1;
      p.focus();
    }
  }

  // ticket Q: after a yes, the share line: plain links to each network's own share address, and copy link
  function shareLine(task) {
    var links = SHARE && task && SHARE.links[task];
    if (!links) return;
    var group = document.createElement("div");
    var q = document.createElement("p");
    q.id = "job-share-q";
    q.textContent = SHARE.line;
    group.setAttribute("role", "group");
    group.setAttribute("aria-labelledby", q.id);
    group.appendChild(q);
    var row = document.createElement("div");
    row.className = "choices";
    var note = document.createElement("p");
    note.className = "small";
    note.setAttribute("aria-live", "polite");
    SHARE.networks.forEach(function (n) {
      var a = document.createElement("a");
      a.className = "choice";
      a.href = links[n[0]];
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = n[1];
      a.addEventListener("click", function () { shareCounted(task, n[0]); });
      row.appendChild(a);
    });
    var c = document.createElement("button");
    c.type = "button";
    c.className = "choice";
    c.textContent = SHARE.copy;
    c.addEventListener("click", function () {
      shareCounted(task, "copy");
      copy(links.copy, function (ok) {
        note.textContent = ok ? SHARE.copied : SHARE.copy_failed.replace("{url}", links.copy);
      });
    });
    row.appendChild(c);
    group.appendChild(row);
    group.appendChild(note);
    askEl.appendChild(group);
  }
  function shareCounted(task, network) {   // once a page load per network
    if (shared[network]) return;
    shared[network] = true;
    var f = { step: "share", task: task, network: network, test: ours };
    if (jobWords.from) f.from = jobWords.from;
    if (jobWords.ad) f.ad = jobWords.ad;
    seen(mark(f));
  }
  function copy(text, done) {
    function old() {
      try {
        var t = document.createElement("textarea");
        t.value = text;
        t.setAttribute("readonly", "");
        t.style.position = "fixed";
        t.style.opacity = "0";
        document.body.appendChild(t);
        t.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(t);
        done(ok);
      } catch (e) { done(false); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, old);
    } else {
      old();
    }
  }

  // ticket P: "did you get what you needed?"
  function watch(task) {   // the result is there: the question comes after LOOK_SECS seconds on the screen
    if (!FB || !askEl || lookTimer || asking) return;
    lookTimer = setInterval(function () {
      if (document.visibilityState !== "hidden") looked += 1;
      if (looked >= LOOK_SECS) ask(task);
    }, 1000);
  }
  function tell(fields) {   // the answer, to the job's own address; never waited for, never tried again
    try {
      var x = new XMLHttpRequest();
      x.open("POST", API + "/jobs/" + encodeURIComponent(id) + "/feedback");
      x.onerror = x.ontimeout = function () {};
      x.send(JSON.stringify(fields));   // a string: text/plain, so no preflight
    } catch (e) { /* the page goes on */ }
  }
  function line(question, words, pick, focus) {   // one quiet line: the question and its buttons
    askEl.innerHTML = "";
    var group = document.createElement("div");
    var q = document.createElement("p");
    lines += 1;
    q.id = "job-ask-q" + lines;
    q.textContent = question;
    group.setAttribute("role", "group");
    group.setAttribute("aria-labelledby", q.id);
    group.appendChild(q);
    var row = document.createElement("div");
    row.className = "choices";
    words.forEach(function (w) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "choice";
      b.textContent = w[1];
      b.addEventListener("click", function () { pick(w[0]); });
      row.appendChild(b);
    });
    group.appendChild(row);
    askEl.appendChild(group);
    if (focus && row.firstChild) row.firstChild.focus();
  }
  function thanks() {
    askEl.innerHTML = "";
    var p = document.createElement("p");
    p.textContent = FB.thanks;
    p.tabIndex = -1;
    askEl.appendChild(p);
    p.focus();
  }
  function ask(task) {
    if (asking || !FB || !askEl || last.state !== "done") return;
    asking = true;
    if (lookTimer) clearInterval(lookTimer);
    story.asked = true;
    line(FB.question, FB.got, function (word) {
      story.answered = true;
      tell({ got: word });
      var more = FB.more, price = task && DATA.tasks[task] && DATA.tasks[task].regular;
      if (word !== "yes") {
        line(FB.why_question, FB.why, function (why) { tell({ why: why }); thanks(); }, true);
      } else if (more && price) {   // a further line after a yes, when the page data holds one
        line(more.question.replace("{price}", price), more.words, function (w) {
          var f = {};
          f[more.field] = w;
          tell(f);
          thanks();
          shareLine(task);
        }, true);
      } else {
        thanks();
        shareLine(task);
      }
    }, false);
  }

  function next() {
    var age = (Date.now() - started) / 1000;
    setTimeout(poll, misses > 3 ? 15000 : age < 120 ? 3000 : age < 900 ? 6000 : 15000);
  }
  function poll() {
    var xhr = new XMLHttpRequest();
    xhr.open("GET", API + "/jobs/" + encodeURIComponent(id));
    xhr.timeout = 20000;
    xhr.onload = function () {
      var j = null;
      try { j = JSON.parse(xhr.responseText); } catch (e) { j = null; }
      if (xhr.status === 200 && j && j.ok) {
        misses = 0;
        net("");
        ours = j.test === true;
        var more = !render(j);
        counted(j.task, j.state);
        if (more) next();
        return;
      }
      if (j && j.error && xhr.status < 500) {
        net("");
        end(SENT.refusals[j.error] || j.message || SENT.refusals.other);
        counted(null, "gone");
        return;
      }
      miss();
    };
    xhr.onerror = xhr.ontimeout = miss;
    xhr.send();
  }
  function miss() {
    misses += 1;
    net(SENT.lost);
    next();
  }
  poll();
})();
