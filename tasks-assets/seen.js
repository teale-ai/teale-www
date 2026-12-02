/* The visit count (ticket O): counts only. One small call to our own API, POST /seen, made with
   navigator.sendBeacon and a string, so the browser sends it as text/plain without a preflight. It never waits, never
   tries again, swallows every failure without a word and changes nothing a visitor sees: with the API out of reach the
   page works exactly as before. Nothing is stored in the browser (no cookie, no localStorage, no sessionStorage, no
   IndexedDB) and no call carries an id of any kind. Every value is one word from a fixed list the API holds:
     page    this page (the script tag's data-page: a task, tasks, history, job)
     step    open (once a page load; the job page sends it itself, after its first answer), files, refused, download
     device  phone, tablet or desktop (device() below)
     from    with open: where the visit came from, as one word (from() below); the address never leaves the browser
     test    true when the page was opened with our test key (?t=...; the key itself is never put in a call) or shows
             one of our test jobs
     auto    true when a program drives the browser (navigator.webdriver)
   app.js and job.js send their steps through window.tealeSeen(fields). In node (the tests) only the two pure functions
   are given out. */
(function () {
  "use strict";
  var TEALE = ["teale.com", "www.teale.com"];
  var OURS = ["tasks", "history", "job"];   // our pages on teale.com that can send a referrer (a task page sends none)
  var WORDS = ["google", "bing", "duckduckgo", "yahoo", "brave", "chatgpt", "perplexity", "claude", "gemini",
               "copilot"];
  var ENGINES = [   // [word, the host or the end of it]; the first that fits wins, so gemini comes before google
    ["gemini", "gemini.google.com"], ["gemini", "bard.google.com"], ["google", "google"],
    ["copilot", "copilot.microsoft.com"], ["copilot", "copilot.cloud.microsoft"], ["bing", "bing.com"],
    ["duckduckgo", "duckduckgo.com"], ["yahoo", "yahoo"], ["brave", "search.brave.com"],
    ["chatgpt", "chatgpt.com"], ["chatgpt", "chat.openai.com"], ["perplexity", "perplexity.ai"],
    ["claude", "claude.ai"]
  ];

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
  // part of its path), or from utm_source when there is no referring address; here is this page's own host
  function from(referrer, search, here) {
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
      if (teale && OURS.indexOf(first) < 0) return "teale";
      return "own";
    }
    return engine(host) || "other";
  }

  if (typeof module === "object" && module.exports) {   // node: the tests of the two pure functions
    module.exports = { device: device, from: from };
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

  function send(fields) {
    try {
      if (!API || !PAGE) return;
      var body = { page: PAGE, device: DEVICE };
      for (var k in fields) if (Object.prototype.hasOwnProperty.call(fields, k) && k !== "test") body[k] = fields[k];
      if (TEST || fields.test === true) body.test = true;
      if (navigator.webdriver) body.auto = true;
      var text = JSON.stringify(body);
      if (navigator.sendBeacon) { navigator.sendBeacon(API + "/seen", text); return; }
      var x = new XMLHttpRequest();   // only where there is no sendBeacon: a string is text/plain here too
      x.open("POST", API + "/seen");
      x.onerror = x.ontimeout = function () {};
      x.send(text);
    } catch (e) { /* counted or not, the page goes on */ }
  }
  send.device = DEVICE;
  window.tealeSeen = send;
  if (PAGE && PAGE !== "job") send({ step: "open", from: from(document.referrer, location.search, location.hostname) });
})();
