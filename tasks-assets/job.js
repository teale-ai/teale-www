/* The job page: reads the job id from the address's fragment (never sent to this site's server), asks the API how
   the job is doing, and shows the finished files: a download button for each, pictures also on the page. A lost
   connection is said plainly and tried again. Nothing is stored in the browser.
   The visit count (ticket O, seen.js): open once, after the first answer about the job (with its task and its state
   as one word), and download when a download button is pressed (with the file's number). The page's own pictures
   carry the mark ?shown=1, so the API can tell a picture shown from a file taken; the buttons do not. */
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
  var WORD = { awaiting_payment: "waiting", received: "waiting", working: "working", done: "done",
               needs_info: "needs_info", failed: "failed" };   // anything else, and no job at all: gone

  function counted(task, state) {   // the open of this page load, once
    if (opened) return;
    opened = true;
    var f = { step: "open", state: WORD[state] || "gone", test: ours };
    if (task && DATA.tasks[task]) f.task = task;
    seen(f);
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
        if (task && r.n >= 1 && r.n <= 9) seen({ step: "download", task: task, n: String(r.n), test: ours });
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
